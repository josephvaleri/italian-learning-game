/* =====================================================================
   🎙️ Conversazione — hands-free spoken Italian practice (B1)
   - Voice:          Azure Speech neural Italian voices (text to speech)
   - Listening:      Azure Speech continuous recognition, no talk button
   - Pronunciation:  Azure pronunciation assessment (accuracy, fluency)
   - Tutor & grammar scoring: Claude API
   Keys are entered in Settings and stored only in this browser.
   ===================================================================== */
(function () {
    'use strict';

    const SDK_URL = 'https://cdn.jsdelivr.net/npm/microsoft-cognitiveservices-speech-sdk@1.53.0/distrib/browser/microsoft.cognitiveservices.speech.sdk.bundle-min.js';
    const CLAUDE_URL = 'https://api.anthropic.com/v1/messages';
    const NEWS_URL = 'https://easyitaliannews.com/';
    const MODELS = [
        { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (recommended)' },
        { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (cheapest)' }
    ];
    const FREE_STT_SECONDS = 5 * 3600;     // Azure free tier: 5 audio hours / month
    const FREE_TTS_CHARS = 500000;         // Azure free tier: 0.5M characters / month
    const SEGMENT_SILENCE_MS = 800;        // silence that closes one spoken phrase
    const IDLE_PAUSE_MS = 30000;           // pause the mic if nothing is said for 30 s
    const MAX_HISTORY = 24;                // messages kept in the tutor's memory

    // ------------------------------------------------------------------ storage
    const store = {
        get(k, d) { try { const v = localStorage.getItem('conv_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
        set(k, v) { try { localStorage.setItem('conv_' + k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
    };
    function settings() {
        return {
            azureKey: store.get('azureKey', ''),
            region: store.get('region', 'westeurope'),
            claudeKey: store.get('claudeKey', ''),
            model: store.get('model', MODELS[0].id),
            voice: store.get('voice', ''),
            voiceName: store.get('voiceName', ''),
            speed: Number(store.get('speed', 0.85)),
            waitMs: Number(store.get('waitMs', 2000)),
            name: store.get('name', ''),
            about: store.get('about', ''),
            beep: store.get('beep', true),
            style: store.get('style', 'chat'),
            topic: store.get('topic', 'surprise')
        };
    }
    function monthKey() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
    function addUsage(kind, amount) {
        if (!(amount > 0)) return;
        const u = store.get('usage', {}); const m = monthKey();
        u[m] = u[m] || { stt: 0, tts: 0 }; u[m][kind] += amount; store.set('usage', u);
    }
    function usageNow() { return store.get('usage', {})[monthKey()] || { stt: 0, tts: 0 }; }

    // ------------------------------------------------------------------ helpers
    const $ = (sel) => document.querySelector(sel);
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
    function xmlEsc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c])); }
    function sample(arr, n) {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
        return a.slice(0, n);
    }
    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
    function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
    function scoreClass(v) { return v == null ? '' : v >= 80 ? 'good' : v >= 60 ? 'ok' : 'low'; }
    function fmtScore(v) { return v == null ? '—' : Math.round(v); }
    function data() { try { return (typeof gameData !== 'undefined' && gameData) ? gameData : null; } catch (e) { return null; } }

    let sdkPromise = null;
    function loadSDK() {
        if (window.SpeechSDK) return Promise.resolve(window.SpeechSDK);
        if (!sdkPromise) {
            sdkPromise = new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = SDK_URL; s.async = true;
                s.onload = () => window.SpeechSDK ? resolve(window.SpeechSDK) : reject(new Error('Azure Speech SDK did not load.'));
                s.onerror = () => { sdkPromise = null; reject(new Error('Could not download the Azure Speech SDK. Check your internet connection.')); };
                document.head.appendChild(s);
            });
        }
        return sdkPromise;
    }

    // ------------------------------------------------------------------ styles
    function injectStyles() {
        if (document.getElementById('cv-styles')) return;
        const css = `
        .cv-wrap { max-width: 760px; margin: 0 auto; }
        .cv-top { display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:18px; }
        .cv-top .back-btn { margin-bottom:0; }
        .cv-title { font-family:'DM Serif Display',serif; color:var(--accent-secondary); font-size:1.9rem; margin-bottom:6px; }
        .cv-sub { color:var(--text-secondary); margin-bottom:22px; line-height:1.5; }
        .cv-field { margin-bottom:18px; }
        .cv-field label { display:block; font-weight:700; margin-bottom:6px; color:var(--text-primary); }
        .cv-field .hint { font-size:0.85rem; color:var(--text-secondary); margin-top:4px; line-height:1.4; }
        .cv-field input[type=text], .cv-field input[type=password], .cv-field select, .cv-field textarea {
            width:100%; padding:10px 12px; border:2px solid var(--border); border-radius:8px; font-size:1rem; font-family:'Karla',sans-serif; background:white; }
        .cv-field textarea { min-height:70px; resize:vertical; }
        .cv-row { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
        .cv-row > * { flex: 0 0 auto; }
        .cv-row .grow { flex:1 1 200px; }
        .cv-seg { display:flex; border:2px solid var(--accent-secondary); border-radius:8px; overflow:hidden; }
        .cv-seg button { flex:1; background:white; color:var(--accent-secondary); border-radius:0; padding:10px 14px; transform:none; }
        .cv-seg button.active { background:var(--accent-secondary); color:white; }
        .cv-seg button:hover { transform:none; }
        .cv-speed { display:flex; align-items:center; gap:10px; }
        .cv-speed input[type=range] { flex:1; accent-color: var(--accent-secondary); }
        .cv-speed .val { font-weight:700; min-width:52px; text-align:right; color:var(--accent-secondary); }
        .cv-btn-big { font-size:1.15rem; padding:14px 28px; }
        .cv-btn-alt { background:white; color:var(--accent-secondary); border:2px solid var(--accent-secondary); }
        .cv-btn-alt:hover { background:var(--bg-secondary); }
        .cv-btn-danger { background:var(--accent-primary); }
        .cv-btn-danger:hover { background:#c94a2f; }
        .cv-btn-small { padding:8px 14px; font-size:0.9rem; }
        .cv-note { background:var(--bg-secondary); border-radius:10px; padding:12px 14px; font-size:0.9rem; line-height:1.5; color:var(--text-secondary); margin:14px 0; }
        .cv-warn { background:#FFF3E0; border:2px solid #FFB74D; color:#8a4b00; border-radius:10px; padding:12px 14px; margin:14px 0; line-height:1.5; }
        .cv-err { background:#FFEBEE; border:2px solid var(--error); color:#C62828; border-radius:10px; padding:12px 14px; margin:14px 0; line-height:1.5; }
        .cv-ok { color:#2E7D32; font-weight:700; }
        .cv-status { display:flex; align-items:center; gap:10px; font-weight:700; font-size:1.05rem; padding:10px 14px; border-radius:30px; background:var(--bg-secondary); }
        .cv-dot { width:14px; height:14px; border-radius:50%; background:#aaa; flex:0 0 14px; }
        .cv-status.listening .cv-dot { background:#4CAF50; animation: cvpulse 1.2s infinite; }
        .cv-status.speaking .cv-dot { background:var(--accent-secondary); animation: cvpulse 0.9s infinite; }
        .cv-status.thinking .cv-dot { background:#FFB300; animation: cvpulse 0.7s infinite; }
        .cv-status.paused .cv-dot { background:#9E9E9E; }
        .cv-status.drill .cv-dot { background:var(--accent-primary); animation: cvpulse 1.2s infinite; }
        .cv-status.error .cv-dot { background:var(--error); }
        @keyframes cvpulse { 0%,100% { transform:scale(1); opacity:1; } 50% { transform:scale(1.35); opacity:0.6; } }
        .cv-tutor { border:3px solid var(--accent-secondary); border-radius:16px; padding:20px; margin:18px 0; background:#F4FAF7; }
        .cv-tutor-head { display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; }
        .cv-tutor-name { font-weight:700; color:var(--accent-secondary); font-size:1.05rem; }
        .cv-tutor-text { margin-top:14px; font-size:1.25rem; line-height:1.55; }
        .cv-tutor-en { margin-top:8px; color:var(--text-secondary); font-style:italic; line-height:1.5; }
        .cv-hidden-hint { margin-top:12px; color:var(--text-secondary); font-style:italic; }
        .cv-live { min-height:28px; color:var(--text-secondary); font-style:italic; margin:6px 4px 14px; }
        .cv-card { border:2px solid var(--border); border-radius:14px; padding:16px 18px; margin:14px 0; background:white; }
        .cv-said { font-size:1.05rem; margin-bottom:12px; line-height:1.5; }
        .cv-scores { display:flex; gap:10px; flex-wrap:wrap; margin-bottom:10px; }
        .cv-score { flex:1 1 130px; border-radius:10px; padding:10px; text-align:center; background:var(--bg-primary); border:2px solid var(--border); }
        .cv-score .n { font-family:'DM Serif Display',serif; font-size:1.9rem; }
        .cv-score .l { font-size:0.8rem; color:var(--text-secondary); text-transform:uppercase; letter-spacing:0.04em; }
        .cv-score.good { border-color:#81C784; } .cv-score.good .n { color:#2E7D32; }
        .cv-score.ok { border-color:#FFB74D; } .cv-score.ok .n { color:#B26A00; }
        .cv-score.low { border-color:#E57373; } .cv-score.low .n { color:#C62828; }
        .cv-fb { line-height:1.5; margin:8px 0; }
        .cv-corr { margin:8px 0 0 0; padding-left:0; list-style:none; }
        .cv-corr li { padding:8px 10px; border-left:4px solid var(--accent-primary); background:#FFF8F5; margin-bottom:6px; border-radius:4px; line-height:1.45; }
        .cv-corr .said { text-decoration:line-through; color:#C62828; }
        .cv-corr .better { color:#2E7D32; font-weight:700; }
        .cv-corr .why { display:block; font-size:0.88rem; color:var(--text-secondary); margin-top:2px; }
        .cv-chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
        .cv-chip { background:#FFEBEE; color:#C62828; border-radius:20px; padding:4px 10px; font-size:0.9rem; font-weight:600; }
        .cv-drill { margin-top:12px; padding-top:12px; border-top:1px dashed var(--border); }
        .cv-drill .sent { font-size:1.1rem; color:#2E7D32; margin:6px 0 10px; line-height:1.5; }
        .cv-controls { display:flex; gap:10px; flex-wrap:wrap; justify-content:center; margin:16px 0; }
        .cv-history-title { margin-top:26px; font-weight:700; color:var(--text-secondary); }
        .cv-sum-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:12px; margin:16px 0; }
        .cv-list { line-height:1.7; margin-left:20px; }
        .cv-usage { font-size:0.9rem; color:var(--text-secondary); }
        .cv-bar { height:8px; background:var(--bg-secondary); border-radius:4px; overflow:hidden; margin:4px 0 10px; }
        .cv-bar > div { height:100%; background:var(--accent-secondary); }
        .cv-spin { display:inline-block; width:16px; height:16px; border:3px solid var(--border); border-top-color:var(--accent-primary); border-radius:50%; animation: spin 1s linear infinite; vertical-align:middle; margin-right:6px; }
        `;
        const el = document.createElement('style'); el.id = 'cv-styles'; el.textContent = css; document.head.appendChild(el);
    }

    // ------------------------------------------------------------------ state
    let st = null;   // current session state
    let audioCtx = null;
    const player = { el: null, synthSpeed: 1 };   // the audio clip currently playing

    function area() { return document.getElementById('gameArea'); }

    // ------------------------------------------------------------------ topics
    const SURPRISE_TOPICS = [
        'il fine settimana appena passato e i programmi per il prossimo', 'il cibo e la cucina italiana', 'i viaggi e le vacanze',
        'la vita quotidiana in Italia', 'i ricordi d\'infanzia', 'il lavoro e la giornata tipo', 'i film, le serie TV e i libri',
        'lo sport e il tempo libero', 'le feste e le tradizioni italiane', 'il tempo e le stagioni', 'la casa e il quartiere',
        'fare la spesa e il mercato', 'gli animali domestici', 'la tecnologia nella vita di tutti i giorni', 'la salute e il benessere',
        'la musica', 'gli amici e la famiglia', 'un ristorante o un piatto preferito', 'una città italiana da visitare', 'il caffè e il bar italiano'
    ];
    const SKIP_CATS = new Set(['general', 'adjective', 'adverb', 'conj/prep/conn', 'general phrase', 'key phrase', 'idiom', 'medical', 'dirty / slang', 'general verb']);

    function vocabCategories() {
        const gd = data(); if (!gd) return [];
        const counts = {};
        const add = (c) => {
            if (!c) return; const name = String(c).trim().replace(/^Daily life$/i, 'Daily Life');
            if (!name || SKIP_CATS.has(name.toLowerCase())) return;
            counts[name] = (counts[name] || 0) + 1;
        };
        (gd.vocab || []).forEach(v => add(v.category));
        (gd.phrases || []).forEach(p => add(p.category));
        return Object.keys(counts).filter(c => counts[c] >= 4).sort();
    }
    function topicOptions() {
        const opts = [
            { v: 'surprise', l: '🎲 Sorprendimi (surprise me)' },
            { v: 'news', l: '📰 Easy Italian News — a recent story' }
        ];
        vocabCategories().forEach(c => opts.push({ v: 'cat:' + c, l: '📚 My vocabulary: ' + c }));
        const gd = data();
        if (gd && gd.medical && gd.medical.length) opts.push({ v: 'medical', l: '🏥 My vocabulary: Medical' });
        if (gd && gd.idioms && gd.idioms.length) opts.push({ v: 'idioms', l: '💬 My idioms (modi di dire)' });
        if (gd && gd.tenses && gd.tenses.length) opts.push({ v: 'tenses', l: '⏰ Verb tenses in conversation' });
        opts.push({ v: 'custom', l: '✍️ I\'ll choose the topic…' });
        return opts;
    }
    function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
    function pairs(items, n) { return sample(items.filter(x => clean(x.italian)), n).map(x => ({ it: clean(x.italian), en: clean(x.english) })); }

    function resolveTopic(choice, customText) {
        const gd = data() || { vocab: [], phrases: [], idioms: [], medical: [], tenses: [] };
        if (choice === 'custom') {
            return { label: customText, brief: 'The learner chose this topic: "' + customText + '".', vocab: pairs(gd.vocab || [], 8) };
        }
        if (choice.startsWith('cat:')) {
            const cat = choice.slice(4).toLowerCase();
            const items = (gd.vocab || []).concat(gd.phrases || []).filter(x => String(x.category || '').trim().toLowerCase() === cat);
            return { label: choice.slice(4), brief: 'A conversation that naturally uses the learner\'s vocabulary category "' + choice.slice(4) + '". Choose a concrete, everyday situation where these words come up.', vocab: pairs(items, 12) };
        }
        if (choice === 'medical') {
            return { label: 'Medicina', brief: 'Health and medical situations: a visit to the doctor or pharmacy, describing symptoms, the body, staying healthy. Keep it practical and light (no graphic or upsetting content).', vocab: pairs(gd.medical || [], 12) };
        }
        if (choice === 'idioms') {
            return { label: 'Modi di dire', brief: 'Italian idioms. Every few turns, use one of these idioms naturally in context, then ask the learner what they think it means or when they would use it.', vocab: pairs(gd.idioms || [], 6) };
        }
        if (choice === 'tenses') {
            const verbs = sample((gd.tenses || []).map(t => clean(t.rootVerb)).filter(Boolean), 6);
            return { label: 'Verbi e tempi', brief: 'Practise verb tenses through real conversation: alternate questions about the past (passato prossimo vs imperfetto), plans for the future (futuro semplice) and hypothetical wishes (condizionale). Try to use these verbs: ' + verbs.join(', ') + '.', vocab: [] };
        }
        // surprise
        const t = SURPRISE_TOPICS[Math.floor(Math.random() * SURPRISE_TOPICS.length)];
        return { label: t.charAt(0).toUpperCase() + t.slice(1), brief: 'Everyday topic: ' + t + '.', vocab: pairs(gd.vocab || [], 8) };
    }

    // ------------------------------------------------------------------ Claude
    async function claudeCall(body, opts) {
        const s = settings();
        const headers = {
            'x-api-key': s.claudeKey,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json',
            'anthropic-dangerous-direct-browser-access': 'true'
        };
        if (opts && opts.beta) headers['anthropic-beta'] = opts.beta;
        let lastErr = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            let r;
            try {
                r = await fetch(CLAUDE_URL, { method: 'POST', headers, body: JSON.stringify(body) });
            } catch (netErr) {
                lastErr = new Error('Could not reach Claude (network error).'); lastErr.status = 0;
                await sleep(1500); continue;
            }
            const j = await r.json().catch(() => ({}));
            if (r.ok) return j;
            const msg = (j.error && j.error.message) || ('HTTP ' + r.status);
            lastErr = new Error(msg); lastErr.status = r.status; lastErr.type = j.error && j.error.type;
            if (r.status === 429 || r.status === 529 || r.status >= 500) { await sleep(2000 * (attempt + 1)); continue; }
            break;
        }
        throw lastErr;
    }
    function claudeErrorText(e) {
        if (!e) return 'Unknown error.';
        if (e.status === 401) return 'Claude rejected the API key. Check it in Settings.';
        if (e.status === 403) return 'Claude refused the request (permission). Check the API key in Settings.';
        if (e.status === 400 && /credit|balance|billing/i.test(e.message)) return 'Your Claude API account has no credit left. Check your monthly Ultra credits in the Claude Console.';
        if (e.status === 404 && /model/i.test(e.message)) return 'The selected Claude model is not available to this key. Try the other model in Settings.';
        if (e.status === 429) return 'Claude is rate-limiting requests. Wait a moment and try again.';
        if (e.status === 529) return 'Claude is overloaded right now. Try again in a minute.';
        return 'Claude error: ' + e.message;
    }

    // JSON schema for the tutor's reply (Claude structured outputs: output_config.format).
    // Newer models (e.g. Claude Sonnet 5.5) reject forced tool use, so we ask for JSON instead.
    const TUTOR_SCHEMA = {
            type: 'object',
            properties: {
                reply_it: { type: 'string', description: 'What you say next, in Italian. It is converted to speech, so write it exactly as it should be spoken.' },
                reply_en: { type: 'string', description: 'A faithful English translation of reply_it.' },
                feedback: {
                    type: 'object',
                    description: 'Assessment of the learner\'s LAST message. Omit on your opening turn.',
                    properties: {
                        accuracy: { type: 'integer', description: 'Grammar, vocabulary and naturalness score from 0 to 100, using the rubric in the system prompt.' },
                        summary_en: { type: 'string', description: 'One short, specific, encouraging sentence in English.' },
                        corrected_it: { type: 'string', description: 'The learner\'s whole message rewritten as natural, correct Italian with the same meaning. Identical if already correct.' },
                        corrections: {
                            type: 'array',
                            description: 'Real errors only, most important first, at most 4. Empty if none.',
                            items: {
                                type: 'object',
                                properties: {
                                    said: { type: 'string', description: 'The learner\'s words.' },
                                    better: { type: 'string', description: 'The corrected words.' },
                                    why_en: { type: 'string', description: 'Brief explanation in English.' }
                                },
                                required: ['said', 'better', 'why_en'],
                                additionalProperties: false
                            }
                        }
                    },
                    required: ['accuracy', 'summary_en', 'corrected_it', 'corrections'],
                    additionalProperties: false
                }
            },
            required: ['reply_it', 'reply_en'],
            additionalProperties: false
    };

    // Read Claude's structured JSON reply (the text block; thinking blocks are skipped).
    function readJson(j) {
        if (j.stop_reason === 'refusal') throw new Error('Claude declined to answer that turn. Try saying it another way.');
        if (j.stop_reason === 'max_tokens') throw new Error('Claude\'s reply was cut off. Try again.');
        const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
        try { return JSON.parse(text); } catch (e) { throw new Error('Claude returned an unexpected answer. Try again.'); }
    }

    function systemPrompt() {
        const s = settings();
        const tutor = s.voiceName || 'Chiara';
        const learner = s.name ? s.name : 'the learner';
        const t = st.topic;
        let p = `You are ${tutor}, a warm, patient native Italian conversation partner and tutor. You are talking out loud, by voice, with ${learner}, an adult English speaker whose Italian is at CEFR level B1.`;
        if (s.about) p += ` What the learner has shared about themselves: ${s.about}`;
        p += `

HOW YOU SPEAK (reply_it is converted to speech, so write it exactly as you would say it)
- Natural, friendly spoken Italian at B1 level: common vocabulary, clear sentences of at most about 15 words.
- Use mainly presente, passato prossimo, imperfetto, futuro semplice and condizionale presente. Avoid congiuntivo imperfetto, trapassato and passato remoto unless the learner uses them first; a simple congiuntivo presente after common expressions (penso che, spero che) is fine.
- 1 to 3 sentences per turn (about 15–45 words). Usually end with ONE clear, open question that invites a full answer — never several questions at once.
- No lists, emoji, markdown, parentheses, English words or stage directions in reply_it.
- Use "tu" with the learner.
- Recasting: if the learner made a mistake, naturally reuse the correct form in your reply (learner: "ieri ho andato al mare" → you: "Ah, sei andato al mare! …"). Never lecture in reply_it — explicit corrections go in feedback.
- If the learner says they did not understand (non ho capito, puoi ripetere, più piano…), say the same idea again more simply, with shorter sentences and easier words.
- If the learner asks how to say something, or switches to English, give the Italian briefly, encourage them to use it, then continue in Italian.
- Occasionally (not every turn), when a pronunciation note lists a word, use that word naturally in your reply so the learner hears it pronounced well.
- Stay around the topic, but follow the learner if they take the conversation somewhere interesting.

CONVERSATION STYLE: ${s.style === 'questions'
            ? 'Interview / questions and answers. You lead: ask open questions about the topic, follow up on what the learner says (perché? come? quando? e poi?), and react briefly before the next question. Keep your own comments short so the learner does most of the talking.'
            : 'Casual chat between friends. React naturally, share short opinions and small, plausible experiences of your own, and ask the learner about theirs. Keep a balanced back-and-forth, but let the learner speak at least as much as you.'}

TOPIC: ${t.brief}`;
        if (t.vocab && t.vocab.length) {
            p += `\n\nTARGET VOCABULARY from the learner's own word list. Use some of these words naturally over the conversation (at most 2–3 per turn) and create chances for the learner to use them:\n` +
                t.vocab.map(v => `- ${v.it}${v.en ? ' = ' + v.en : ''}`).join('\n');
        }
        if (t.news) {
            p += `\n\nNEWS STORY (from Easy Italian News) to discuss. On your opening turn, retell it simply in up to 5 short sentences, then ask what the learner thinks. Later, connect it to the learner's own life and opinions.\nTitle: ${t.news.title}\nSummary: ${t.news.summary_it}`;
            if (t.news.key_vocab && t.news.key_vocab.length) p += `\nUseful words: ${t.news.key_vocab.map(v => v.it + (v.en ? ' = ' + v.en : '')).join('; ')}`;
        }
        p += `

FEEDBACK (the feedback field is about the learner's LAST message only; omit it on your opening turn)
The learner's words come from automatic speech recognition. Ignore punctuation, capitalisation and obvious recognition slips (a homophone, a missing accent); judge the Italian the learner actually produced. If the transcript makes no sense at all, assume a recognition problem, score only what you can judge, and kindly ask them in reply_it to say it again.
accuracy (grammar, vocabulary, naturalness), 0–100:
  90–100 correct and natural, minor slips at most
  75–89  small errors that do not affect meaning
  60–74  several errors, meaning still clear
  40–59  frequent errors, meaning partly unclear
  0–39   very hard to understand, or not in Italian
A very short answer ("sì", "non lo so") that is correct can score high, but say in summary_en that a fuller answer would be better practice.
summary_en: one short, specific, encouraging sentence in English.
corrected_it: the learner's whole message as natural, correct Italian with the same meaning (identical if already correct).
corrections: each real error (at most 4, most important first) with said, better and a brief English why_en. Empty array if there were no errors.

Reply only with the JSON object described by the response format.`;
        return p;
    }

    function trimmedHistory() {
        let h = st.history.slice(-MAX_HISTORY);
        while (h.length && h[0].role !== 'user') h = h.slice(1);
        // keep the opening instruction so the tutor always knows how the session began
        if (st.history.length > MAX_HISTORY && st.history[0] && h[0] !== st.history[0]) {
            h = [{ role: 'user', content: st.history[0].content + '\n[Earlier turns of the conversation omitted.]' }, { role: 'assistant', content: '…' }].concat(h);
        }
        return h;
    }

    async function tutorCall() {
        const s = settings();
        const body = {
            model: s.model,
            max_tokens: 4000,   // includes the model's own thinking
            system: [{ type: 'text', text: systemPrompt(), cache_control: { type: 'ephemeral' } }],
            output_config: { effort: 'medium', format: { type: 'json_schema', schema: TUTOR_SCHEMA } },
            messages: trimmedHistory()
        };
        const out = readJson(await claudeCall(body));
        if (!out || !out.reply_it) throw new Error('Claude returned an unexpected answer. Try again.');
        if (out.feedback) {
            const a = Number(out.feedback.accuracy);
            out.feedback.accuracy = isNaN(a) ? null : clamp(Math.round(a), 0, 100);
            if (!Array.isArray(out.feedback.corrections)) out.feedback.corrections = [];
        }
        return out;
    }

    async function fetchNews() {
        const s = settings();
        const prompt = `Open ${NEWS_URL} and pick ONE recent news story that suits a friendly conversation with a B1 learner of Italian (prefer everyday life, Italy, culture, science, food, travel or sport over politics, crime or tragedies). Fetch that article's own page. Then reply with ONLY a JSON object and no other text:
{"title": "...", "url": "...", "summary_it": "a summary in simple B1 Italian, 70-110 words, written in your own words (do not copy sentences)", "key_vocab": [{"it": "...", "en": "..."}]}
key_vocab: 6 to 8 useful words or expressions from the story.`;
        const baseBody = {
            model: s.model,
            max_tokens: 4000,
            tools: [{ type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 4, allowed_domains: ['easyitaliannews.com'] }],
            messages: [{ role: 'user', content: prompt }]
        };
        let beta = null;
        let messages = baseBody.messages.slice();
        let j = null;
        for (let round = 0; round < 4; round++) {
            const body = Object.assign({}, baseBody, { messages });
            try {
                j = await claudeCall(body, beta ? { beta } : null);
            } catch (e) {
                if (!beta && e.status === 400 && /beta|web_fetch|tool/i.test(e.message)) { beta = 'web-fetch-2025-09-10'; round--; continue; }
                throw e;
            }
            if (j.stop_reason === 'pause_turn') { messages = messages.concat([{ role: 'assistant', content: j.content }]); continue; }
            break;
        }
        const text = (j && j.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
        const m = text.match(/\{[\s\S]*\}/);
        if (!m) throw new Error('Could not read a story from Easy Italian News.');
        const news = JSON.parse(m[0]);
        if (!news.title || !news.summary_it) throw new Error('The news story came back incomplete.');
        news.key_vocab = Array.isArray(news.key_vocab) ? news.key_vocab.slice(0, 8) : [];
        return news;
    }

    // ------------------------------------------------------------------ Azure speech
    function speechConfig(override) {
        const s = Object.assign(settings(), override || {});
        const cfg = SpeechSDK.SpeechConfig.fromSubscription(s.azureKey, s.region);
        cfg.speechRecognitionLanguage = 'it-IT';
        if (s.voice) cfg.speechSynthesisVoiceName = s.voice;
        cfg.speechSynthesisOutputFormat = SpeechSDK.SpeechSynthesisOutputFormat.Audio24Khz96KBitRateMonoMp3;
        cfg.setProperty(SpeechSDK.PropertyId.Speech_SegmentationSilenceTimeoutMs, String(SEGMENT_SILENCE_MS));
        return cfg;
    }

    async function listVoices(azureKey, region) {
        await loadSDK();
        const synth = new SpeechSDK.SpeechSynthesizer(speechConfig({ azureKey, region, voice: '' }), null);
        try {
            const res = await synth.getVoicesAsync('it-IT');
            if (res.reason !== SpeechSDK.ResultReason.VoicesListRetrieved) throw new Error(res.errorDetails || 'Could not get the voice list.');
            return res.voices.filter(v => String(v.locale).toLowerCase() === 'it-it').map(v => ({
                shortName: v.shortName,
                localName: v.localName || v.displayName || v.shortName,
                gender: v.gender === SpeechSDK.SynthesisVoiceGender.Female ? 'female' : v.gender === SpeechSDK.SynthesisVoiceGender.Male ? 'male' : '',
                hd: /HD/i.test(v.shortName),
                multi: /Multilingual/i.test(v.shortName)
            }));
        } finally { synth.close(); }
    }

    function ssmlFor(text, voice, speed) {
        const rate = Math.round((speed - 1) * 100);
        return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="it-IT"><voice name="${xmlEsc(voice)}"><prosody rate="${rate >= 0 ? '+' : ''}${rate}%">${xmlEsc(text)}</prosody></voice></speak>`;
    }

    // Synthesize text → {url, speed}. synth is created per call so settings changes apply immediately.
    async function synthesize(text, override) {
        await loadSDK();
        const s = Object.assign(settings(), override || {});
        if (!s.voice) throw new Error('Choose a voice in Settings first.');
        const synth = new SpeechSDK.SpeechSynthesizer(speechConfig(override), null);
        try {
            const result = await new Promise((resolve, reject) => synth.speakSsmlAsync(ssmlFor(text, s.voice, s.speed), resolve, e => reject(new Error(e))));
            if (result.reason !== SpeechSDK.ResultReason.SynthesizingAudioCompleted) {
                const d = SpeechSDK.CancellationDetails.fromResult(result);
                throw azureError(d.ErrorCode, d.errorDetails);
            }
            addUsage('tts', text.length);
            const blob = new Blob([result.audioData], { type: 'audio/mpeg' });
            return { url: URL.createObjectURL(blob), speed: s.speed };
        } finally { synth.close(); }
    }

    function azureError(code, details) {
        const C = SpeechSDK.CancellationErrorCode;
        const d = String(details || '');
        let msg;
        if (code === C.AuthenticationFailure || /401|unauthori[sz]ed|authentication/i.test(d)) msg = 'Azure rejected the Speech key. Check the key and region in Settings (keys only work in the region they were created in).';
        else if ((code === C.TooManyRequests || code === C.Forbidden) && /quota/i.test(d)) msg = 'QUOTA';
        else if (code === C.TooManyRequests) msg = 'Azure is limiting requests right now. Wait a moment and try again.';
        else if (code === C.ConnectionFailure) msg = 'Could not connect to Azure Speech. Check your internet connection.';
        else if (/permission|NotAllowedError|microphone/i.test(d)) msg = 'Chrome is blocking the microphone. Click the camera/microphone icon in the address bar and allow the microphone for this site.';
        else msg = 'Azure Speech error: ' + (d || 'unknown');
        const e = new Error(msg); e.quota = msg === 'QUOTA'; return e;
    }
    const QUOTA_HTML = `<strong>You've used this month's free Azure Speech allowance.</strong><br>
        The free tier stops (it never charges you). To keep practising now, open the Azure portal → your Speech resource →
        <em>Pricing tier</em> → choose <strong>Standard S0</strong>. Microsoft says the change can take up to a few hours to apply.
        Otherwise it starts working again when the free allowance resets next month.`;

    function playUrl(url, synthSpeed) {
        return new Promise(resolve => {
            const a = new Audio(url);
            a.preservesPitch = true;
            a.playbackRate = clamp(settings().speed / (synthSpeed || 1), 0.5, 2);
            player.el = a; player.synthSpeed = synthSpeed || 1;
            const done = () => { if (player.el === a) player.el = null; resolve(); };
            a.onended = done; a.onerror = done;
            a.play().catch(done);
        });
    }
    function stopAudio() { if (player.el) { try { player.el.pause(); } catch (e) { } player.el = null; } }

    function beep() {
        if (!settings().beep) return;
        try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            const o = audioCtx.createOscillator(), g = audioCtx.createGain();
            o.type = 'sine'; o.frequency.value = 880;
            g.gain.setValueAtTime(0.0001, audioCtx.currentTime);
            g.gain.exponentialRampToValueAtTime(0.07, audioCtx.currentTime + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.18);
            o.connect(g).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.2);
        } catch (e) { /* no beep */ }
    }

    // ---- continuous listening
    function makeRecognizer(withPA) {
        const rec = new SpeechSDK.SpeechRecognizer(speechConfig(), SpeechSDK.AudioConfig.fromDefaultMicrophoneInput());
        if (withPA !== false) {
            const pa = new SpeechSDK.PronunciationAssessmentConfig('', SpeechSDK.PronunciationAssessmentGradingSystem.HundredMark, SpeechSDK.PronunciationAssessmentGranularity.Word, false);
            pa.applyTo(rec);
        }
        rec.recognizing = (s, e) => onRecognizing(e);
        rec.recognized = (s, e) => onRecognized(e);
        rec.canceled = (s, e) => onCanceled(e);
        return rec;
    }

    function readPron(result) {
        try {
            const r = SpeechSDK.PronunciationAssessmentResult.fromResult(result);
            if (!r || typeof r.pronunciationScore !== 'number' || isNaN(r.pronunciationScore)) return null;
            const words = ((r.detailResult && r.detailResult.Words) || []).map(w => ({
                w: w.Word,
                s: w.PronunciationAssessment && typeof w.PronunciationAssessment.AccuracyScore === 'number' ? w.PronunciationAssessment.AccuracyScore : null,
                err: (w.PronunciationAssessment && w.PronunciationAssessment.ErrorType) || 'None'
            }));
            return {
                acc: r.accuracyScore, flu: r.fluencyScore, pron: r.pronunciationScore,
                comp: r.completenessScore, words
            };
        } catch (e) { return null; }
    }

    function armIdle() {
        clearTimeout(st.idleTimer);
        st.idleTimer = setTimeout(() => {
            if (st && st.listening && !st.phrases.length) {
                pauseSession('I paused the microphone because I didn\'t hear anything. Press <strong>Riprendi</strong> when you\'re ready.');
            }
        }, IDLE_PAUSE_MS);
    }
    function onRecognizing(e) {
        if (!st || !st.listening) return;
        st.heard = true;
        clearTimeout(st.turnTimer); clearTimeout(st.idleTimer);
        const live = $('#cv-live');
        if (live) live.textContent = '🗣️ ' + st.phrases.map(p => p.text).concat([e.result.text]).join(' ');
    }
    function onRecognized(e) {
        if (!st || !st.listening) return;
        const text = e.result.reason === SpeechSDK.ResultReason.RecognizedSpeech ? clean(e.result.text) : '';
        if (!text) {
            // noise or unclear speech: if nothing has been captured this turn, keep the idle safety timer running
            if (!st.phrases.length) armIdle();
            else { clearTimeout(st.turnTimer); st.turnTimer = setTimeout(() => endTurn(), Math.max(300, settings().waitMs - SEGMENT_SILENCE_MS)); }
            return;
        }
        st.heard = true;
        st.phrases.push({ text, pa: readPron(e.result), dur: (e.result.duration || 0) / 1e7 });
        const live = $('#cv-live'); if (live) live.textContent = '🗣️ ' + st.phrases.map(p => p.text).join(' ');
        clearTimeout(st.turnTimer); clearTimeout(st.idleTimer);
        const wait = Math.max(300, settings().waitMs - SEGMENT_SILENCE_MS);
        st.turnTimer = setTimeout(() => endTurn(), wait);
    }
    function onCanceled(e) {
        if (!st || st.ended) return;
        if (e.reason !== SpeechSDK.CancellationReason.Error) return;
        // If Azure refuses free-speech pronunciation scoring for Italian, carry on listening without it.
        if (e.errorCode === SpeechSDK.CancellationErrorCode.BadRequestParameters && st.unscriptedPA) {
            st.unscriptedPA = false; st.listening = false;
            clearTimeout(st.turnTimer); clearTimeout(st.idleTimer);
            try { st.recognizer.close(); } catch (x) { }
            st.recognizer = makeRecognizer(false); st.micChain = null;
            const box = $('#cv-msg'); if (box) box.innerHTML = `<div class="cv-note">Azure can't score pronunciation on free conversation in Italian, so per-reply pronunciation scores are off. Use 🎯 <em>Try it</em> on each card to get a pronunciation score on the corrected sentence.</div>`;
            startListening();
            return;
        }
        const err = azureError(e.errorCode, e.errorDetails);
        st.listening = false;
        clearTimeout(st.turnTimer); clearTimeout(st.idleTimer);
        showSessionError(err.quota ? QUOTA_HTML : esc(err.message), true);
    }

    // serialise mic start/stop so they never overlap
    function micOp(fn) { st.micChain = (st.micChain || Promise.resolve()).then(fn, fn); return st.micChain; }

    function startListening() {
        if (!st || st.ended || st.paused) return Promise.resolve();
        return micOp(() => new Promise(resolve => {
            if (!st || st.ended || st.paused || st.listening) return resolve();
            st.phrases = []; st.heard = false;
            setPhase('starting');
            st.recognizer.startContinuousRecognitionAsync(() => {
                if (!st || st.ended) return resolve();
                st.listening = true; st.listenStart = performance.now();
                const live = $('#cv-live'); if (live) live.textContent = '';
                setPhase('listening'); beep();
                armIdle();
                resolve();
            }, err => {
                const e = azureError(null, err);
                showSessionError(e.quota ? QUOTA_HTML : esc(e.message), true);
                resolve();
            });
        }));
    }
    function stopListening() {
        return micOp(() => new Promise(resolve => {
            if (!st) return resolve();
            clearTimeout(st.turnTimer); clearTimeout(st.idleTimer);
            if (!st.listening) return resolve();
            st.listening = false;
            addUsage('stt', (performance.now() - st.listenStart) / 1000);
            st.recognizer.stopContinuousRecognitionAsync(() => resolve(), () => resolve());
        }));
    }

    function aggregatePron(phrases) {
        const scored = phrases.filter(p => p.pa);
        if (!scored.length) return null;
        let wSum = 0, acc = 0, pron = 0, dSum = 0, flu = 0;
        const words = [];
        scored.forEach(p => {
            const n = Math.max(1, p.pa.words.length), d = Math.max(0.1, p.dur);
            wSum += n; acc += p.pa.acc * n; pron += p.pa.pron * n;
            dSum += d; flu += p.pa.flu * d;
            p.pa.words.forEach(w => words.push(w));
        });
        const seen = new Set();
        const weak = words
            .filter(w => w.s != null && (w.err === 'Mispronunciation' || w.s < 60))
            .sort((a, b) => a.s - b.s)
            .filter(w => { const k = String(w.w).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
            .slice(0, 5);
        return { acc: acc / wSum, pron: pron / wSum, flu: flu / dSum, weak };
    }

    const REPEAT_RE = /^(scusa[,]?\s*)?(puoi\s+)?ripet(i|ere)(\s+per\s+favore)?[.!?]*$/i;

    async function endTurn() {
        if (!st || !st.listening || !st.phrases.length) return;
        const phrases = st.phrases.slice();
        await stopListening();
        if (!st || st.ended) return;
        const text = phrases.map(p => p.text).join(' ').trim();
        if (REPEAT_RE.test(text)) { await replayTutor(); return; }
        const pron = aggregatePron(phrases);
        if (!pron && !st.pronWarned) st.pronWarned = true;
        let userMsg = `Lo studente ha detto (trascrizione automatica del parlato): "${text}"`;
        if (pron && pron.weak.length) userMsg += `\n[Nota di pronuncia (Azure): parole pronunciate meno bene: ${pron.weak.map(w => `${w.w} (${Math.round(w.s)}/100)`).join(', ')}]`;
        await runTutorTurn(userMsg, { text, pron });
    }

    async function runTutorTurn(userMsg, said) {
        setPhase('thinking');
        const live = $('#cv-live'); if (live) live.textContent = said ? '🗣️ ' + said.text : '';
        st.history.push({ role: 'user', content: userMsg });
        let out;
        try {
            out = await tutorCall();
        } catch (e) {
            st.history.pop();
            st.retry = () => runTutorTurn(userMsg, said);
            showSessionError(esc(claudeErrorText(e)), false, true);
            return;
        }
        if (!st || st.ended) return;
        st.history.push({ role: 'assistant', content: out.reply_it });
        if (said) {
            const turn = { text: said.text, pron: said.pron, fb: out.feedback || null };
            st.turns.push(turn);
            renderTurnCard(turn, st.turns.length - 1);
        }
        st.tutor = { it: out.reply_it, en: out.reply_en || '' };
        st.textShown = false; st.enShown = false;
        renderTutor();
        await speakTutor();
        await startListening();
    }

    async function speakTutor() {
        if (!st || st.ended || !st.tutor) return;
        setPhase('speaking');
        try {
            if (st.lastAudio) URL.revokeObjectURL(st.lastAudio.url);
            st.lastAudio = await synthesize(st.tutor.it);
            if (!st || st.ended) return;
            await playUrl(st.lastAudio.url, st.lastAudio.speed);
        } catch (e) {
            st.lastAudio = null;
            st.textShown = true; renderTutor();
            const msg = e.quota ? QUOTA_HTML : esc(e.message);
            const box = $('#cv-msg'); if (box) box.innerHTML = `<div class="cv-err">${msg}<br>I've shown the text instead.</div>`;
            if (e.quota) { st.paused = true; setPhase('error'); }
        }
    }

    async function replayTutor() {
        if (!st || st.ended || !st.lastAudio) return;
        if (st.phase === 'thinking' || st.phase === 'drill') return;
        if (st.phase === 'speaking' && player.el) { player.el.currentTime = 0; return; }
        const wasListening = st.listening || st.phase === 'listening' || st.phase === 'starting';
        await stopListening();
        setPhase('speaking');
        await playUrl(st.lastAudio.url, st.lastAudio.speed);
        if (!st || st.ended) return;
        if (wasListening || !st.paused) await startListening(); else setPhase('paused');
    }

    // ---- pronunciation drill on the corrected sentence (scripted assessment)
    async function hearSentence(idx) {
        const turn = st.turns[idx]; if (!turn || !turn.fb) return;
        if (st.phase === 'thinking' || st.phase === 'drill') return;
        const wasListening = st.listening;
        await stopListening();
        setPhase('speaking');
        try {
            const a = await synthesize(turn.fb.corrected_it);
            await playUrl(a.url, a.speed);
            URL.revokeObjectURL(a.url);
        } catch (e) {
            const box = $('#cv-msg'); if (box) box.innerHTML = `<div class="cv-err">${e.quota ? QUOTA_HTML : esc(e.message)}</div>`;
        }
        if (!st || st.ended) return;
        if (wasListening || !st.paused) await startListening(); else setPhase('paused');
    }

    async function drillSentence(idx) {
        const turn = st.turns[idx]; if (!turn || !turn.fb || !turn.fb.corrected_it) return;
        if (st.phase === 'thinking' || st.phase === 'drill') return;
        const resume = !st.paused;
        await stopListening();
        setPhase('drill');
        const out = document.getElementById('cv-drill-' + idx);
        if (out) out.innerHTML = `<div class="cv-ok">🎯 Read it aloud now…</div>`;
        beep();
        const rec = new SpeechSDK.SpeechRecognizer(speechConfig(), SpeechSDK.AudioConfig.fromDefaultMicrophoneInput());
        const pa = new SpeechSDK.PronunciationAssessmentConfig(turn.fb.corrected_it, SpeechSDK.PronunciationAssessmentGradingSystem.HundredMark, SpeechSDK.PronunciationAssessmentGranularity.Word, true);
        pa.applyTo(rec);
        const t0 = performance.now();
        const result = await new Promise(resolve => rec.recognizeOnceAsync(resolve, err => resolve({ reason: -1, errorDetails: err })));
        addUsage('stt', (performance.now() - t0) / 1000);
        rec.close();
        let html;
        if (result.reason === SpeechSDK.ResultReason.RecognizedSpeech) {
            const p = readPron(result);
            if (p) {
                const weak = p.words.filter(w => w.err !== 'None' || (w.s != null && w.s < 60));
                html = `<div class="cv-scores">
                    ${scoreBox('Pronuncia', p.pron)}${scoreBox('Precisione', p.acc)}${scoreBox('Fluidità', p.flu)}${scoreBox('Completezza', p.comp)}</div>
                    <div class="cv-said">You said: “${esc(result.text)}”</div>
                    ${weak.length ? `<div>Work on: <div class="cv-chips">${weak.map(w => `<span class="cv-chip">${esc(w.w)}${w.err === 'Omission' ? ' (skipped)' : w.err === 'Insertion' ? ' (extra)' : w.s != null ? ' ' + Math.round(w.s) : ''}</span>`).join('')}</div></div>` : '<div class="cv-ok">Excellent — every word was clear!</div>'}`;
            } else {
                html = `<div class="cv-said">You said: “${esc(result.text)}”</div><div class="cv-note">Azure didn't return a pronunciation score for this attempt.</div>`;
            }
        } else if (result.reason === SpeechSDK.ResultReason.NoMatch) {
            html = `<div class="cv-note">I didn't catch that. Try again a little louder.</div>`;
        } else {
            let msg = 'Something went wrong with the recording.';
            try { const d = SpeechSDK.CancellationDetails.fromResult(result); const e = azureError(d.ErrorCode, d.errorDetails); msg = e.quota ? QUOTA_HTML : esc(e.message); } catch (x) { if (result.errorDetails) msg = esc(azureError(null, result.errorDetails).message); }
            html = `<div class="cv-err">${msg}</div>`;
        }
        turn.drill = html;
        if (out) out.innerHTML = html;
        if (resume && st && !st.ended) await startListening(); else setPhase(st.paused ? 'paused' : 'idle');
    }

    // ------------------------------------------------------------------ session lifecycle
    async function startSession() {
        const s = settings();
        const topicChoice = $('#cv-topic').value;
        const custom = clean(($('#cv-custom') || {}).value || '');
        if (topicChoice === 'custom' && !custom) { $('#cv-home-msg').innerHTML = '<div class="cv-warn">Type the topic you want to talk about.</div>'; return; }
        store.set('topic', topicChoice);
        const btn = $('#cv-start'); btn.disabled = true; btn.innerHTML = '<span class="cv-spin"></span>Preparing…';
        $('#cv-home-msg').innerHTML = '';
        try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state === 'suspended') audioCtx.resume();
        } catch (e) { /* ignore */ }
        try {
            await loadSDK();
            // ask for the microphone up front, so Chrome shows its prompt now
            try {
                const ms = await navigator.mediaDevices.getUserMedia({ audio: true });
                ms.getTracks().forEach(t => t.stop());
            } catch (e) {
                throw new Error('Chrome is blocking the microphone. Click the microphone icon in the address bar, allow it for this site, then press Start again.');
            }
            st = {
                phase: 'idle', history: [], turns: [], phrases: [], listening: false, paused: false, ended: false,
                topic: resolveTopic(topicChoice, custom), started: Date.now(), lastAudio: null
            };
            if (topicChoice === 'news') {
                btn.innerHTML = '<span class="cv-spin"></span>Reading Easy Italian News…';
                try {
                    const news = await fetchNews();
                    st.topic = { label: news.title, brief: 'A recent news story from Easy Italian News (see below).', vocab: [], news };
                } catch (e) {
                    st.topic = resolveTopic('surprise');
                    st.notice = 'I couldn\'t read Easy Italian News just now (' + esc(e.status ? claudeErrorText(e) : e.message) + '), so I picked an everyday topic instead.';
                }
            }
            st.unscriptedPA = true;
            st.recognizer = makeRecognizer(true);
            renderSession();
            const name = s.name ? ' ' + s.name : '';
            const opening = `[Inizio della conversazione] Saluta${name} brevemente e fai la prima domanda sull'argomento.` + (st.topic.news ? ' Prima racconta la notizia in modo semplice, poi chiedi cosa ne pensa.' : '');
            await runTutorTurn(opening, null);
        } catch (e) {
            btn.disabled = false; btn.textContent = '▶ Inizia (Start)';
            $('#cv-home-msg').innerHTML = `<div class="cv-err">${esc(e.status !== undefined ? claudeErrorText(e) : e.message)}</div>`;
            if (st) { try { st.recognizer && st.recognizer.close(); } catch (x) { } st = null; }
        }
    }

    function pauseSession(msgHtml) {
        if (!st || st.ended) return;
        st.paused = true;
        stopListening().then(() => {
            setPhase('paused');
            const box = $('#cv-msg'); if (box && msgHtml) box.innerHTML = `<div class="cv-note">${msgHtml}</div>`;
            updatePauseBtn();
        });
    }
    function resumeSession() {
        if (!st || st.ended) return;
        st.paused = false;
        const box = $('#cv-msg'); if (box) box.innerHTML = '';
        updatePauseBtn();
        startListening();
    }

    async function cleanup() {
        if (!st) return;
        st.ended = true;
        stopAudio();
        clearTimeout(st.turnTimer); clearTimeout(st.idleTimer);
        if (st.listening) {
            addUsage('stt', (performance.now() - st.listenStart) / 1000);
            st.listening = false;
            await new Promise(r => st.recognizer.stopContinuousRecognitionAsync(r, r));
        }
        try { st.recognizer && st.recognizer.close(); } catch (e) { }
        if (st.lastAudio) { try { URL.revokeObjectURL(st.lastAudio.url); } catch (e) { } }
    }

    async function endSession() {
        if (!st) return;
        const ended = st;
        await cleanup();
        renderSummary(ended);
    }

    async function leave() {
        await cleanup();
        st = null;
        if (typeof backToModes === 'function') backToModes();
    }

    // ------------------------------------------------------------------ rendering
    function speedControl(id) {
        const s = settings();
        return `<div class="cv-speed"><span title="Speech speed">🐢</span>
            <input type="range" id="${id}" min="0.5" max="1.2" step="0.05" value="${s.speed}">
            <span title="Speech speed">🐇</span><span class="val" id="${id}-val">${s.speed.toFixed(2)}×</span></div>`;
    }
    function bindSpeed(id) {
        const el = document.getElementById(id); if (!el) return;
        el.addEventListener('input', () => {
            const v = Number(el.value);
            store.set('speed', v);
            const lab = document.getElementById(id + '-val'); if (lab) lab.textContent = v.toFixed(2) + '×';
            if (player.el) player.el.playbackRate = clamp(v / (player.synthSpeed || 1), 0.5, 2);
        });
    }

    function renderHome() {
        injectStyles();
        const s = settings();
        const keysOk = s.azureKey && s.claudeKey && s.voice;
        const opts = topicOptions().map(o => `<option value="${esc(o.v)}"${o.v === s.topic ? ' selected' : ''}>${esc(o.l)}</option>`).join('');
        const u = usageNow();
        area().innerHTML = `<div class="cv-wrap">
            <div class="cv-top"><button class="back-btn" id="cv-back">← Back</button><button class="cv-btn-alt cv-btn-small" id="cv-settings">⚙️ Settings</button></div>
            <div class="cv-title">🎙️ Conversazione</div>
            <div class="cv-sub">A spoken conversation at B1 level. Just talk — no buttons needed. After each reply you get scores for accuracy and pronunciation.</div>
            ${keysOk ? '' : `<div class="cv-warn">First-time setup: open <strong>⚙️ Settings</strong> to add your Azure Speech key, your Claude API key and choose a voice.</div>`}
            <div class="cv-field"><label for="cv-topic">Topic</label><select id="cv-topic">${opts}</select>
                <div id="cv-custom-wrap" style="margin-top:8px;${s.topic === 'custom' ? '' : 'display:none'}"><input type="text" id="cv-custom" placeholder="e.g. la vendemmia, cucinare la pasta, il mio viaggio a Roma"></div></div>
            <div class="cv-field"><label>Style</label>
                <div class="cv-seg"><button id="cv-style-chat" class="${s.style !== 'questions' ? 'active' : ''}">💬 Casual chat</button><button id="cv-style-q" class="${s.style === 'questions' ? 'active' : ''}">❓ Questions for me</button></div></div>
            <div class="cv-field"><label>Speech speed</label>${speedControl('cv-speed-home')}<div class="hint">Saved automatically and used every time until you change it.</div></div>
            <div style="text-align:center;margin-top:24px;"><button class="cv-btn-big" id="cv-start" ${keysOk ? '' : 'disabled'}>▶ Inizia (Start)</button></div>
            <div id="cv-home-msg"></div>
            <div class="cv-note">🎧 Headphones work best. The microphone turns off while the tutor is speaking and opens with a soft beep when it's your turn. Pause for about ${(s.waitMs / 1000).toFixed(1)} seconds when you've finished speaking. Say “ripeti” or press 🔁 to hear the tutor again.</div>
            <div class="cv-usage">Azure use this month (estimated in this browser): ${Math.round(u.stt / 60)} of ${FREE_STT_SECONDS / 60} free listening minutes · ${Math.round(u.tts / 1000)}k of ${FREE_TTS_CHARS / 1000}k free voice characters.</div>
        </div>`;
        $('#cv-back').onclick = leave;
        $('#cv-settings').onclick = renderSettings;
        $('#cv-topic').onchange = () => { $('#cv-custom-wrap').style.display = $('#cv-topic').value === 'custom' ? '' : 'none'; };
        $('#cv-style-chat').onclick = () => { store.set('style', 'chat'); $('#cv-style-chat').classList.add('active'); $('#cv-style-q').classList.remove('active'); };
        $('#cv-style-q').onclick = () => { store.set('style', 'questions'); $('#cv-style-q').classList.add('active'); $('#cv-style-chat').classList.remove('active'); };
        bindSpeed('cv-speed-home');
        $('#cv-start').onclick = startSession;
    }

    function renderSettings() {
        injectStyles();
        const s = settings();
        const models = MODELS.map(m => `<option value="${m.id}"${m.id === s.model ? ' selected' : ''}>${esc(m.label)}</option>`).join('');
        const u = usageNow();
        const sttPct = clamp(u.stt / FREE_STT_SECONDS * 100, 0, 100), ttsPct = clamp(u.tts / FREE_TTS_CHARS * 100, 0, 100);
        area().innerHTML = `<div class="cv-wrap">
            <div class="cv-top"><button class="back-btn" id="cv-sback">← Back</button></div>
            <div class="cv-title">⚙️ Settings</div>
            <div class="cv-note">Your keys are saved only in this browser on this computer (never in the game's code or on GitHub). Anyone using this browser profile could see them.</div>

            <div class="cv-field"><label for="cv-azkey">Azure Speech key</label>
                <div class="cv-row"><input class="grow" type="password" id="cv-azkey" value="${esc(s.azureKey)}" autocomplete="off"><button class="cv-btn-alt cv-btn-small" data-toggle="cv-azkey">Show</button></div>
                <div class="hint">Azure portal → your Speech resource → <em>Keys and Endpoint</em> → KEY 1.</div></div>
            <div class="cv-field"><label for="cv-region">Azure region</label><input type="text" id="cv-region" value="${esc(s.region)}">
                <div class="hint">The “Location/Region” shown on the same page, written like <strong>westeurope</strong>.</div></div>

            <div class="cv-field"><label>Voice</label>
                <div class="cv-row"><select class="grow" id="cv-voice">${s.voice ? `<option value="${esc(s.voice)}" data-name="${esc(s.voiceName)}">${esc(s.voiceName || s.voice)}</option>` : '<option value="">— load the voices first —</option>'}</select>
                <button class="cv-btn-alt cv-btn-small" id="cv-loadvoices">Load voices</button><button class="cv-btn-small" id="cv-preview">▶ Listen</button></div>
                <div class="hint">“Load voices” also checks that your Azure key works. Voices marked HD sound even more natural but cost more after the free tier.</div>
                <div id="cv-voice-msg"></div></div>

            <div class="cv-field"><label for="cv-clkey">Claude API key</label>
                <div class="cv-row"><input class="grow" type="password" id="cv-clkey" value="${esc(s.claudeKey)}" autocomplete="off"><button class="cv-btn-alt cv-btn-small" data-toggle="cv-clkey">Show</button><button class="cv-btn-small" id="cv-testclaude">Test</button></div>
                <div class="hint">From the Claude Console (platform.claude.com) → API keys. Uses your monthly Ultra API credits once linked.</div>
                <div id="cv-claude-msg"></div></div>
            <div class="cv-field"><label for="cv-model">Tutor model</label><select id="cv-model">${models}</select></div>

            <div class="cv-field"><label for="cv-name">Your first name (optional)</label><input type="text" id="cv-name" value="${esc(s.name)}"></div>
            <div class="cv-field"><label for="cv-about">A little about you (optional)</label><textarea id="cv-about" placeholder="e.g. I live in a small town in Italy, I like cooking and wine.">${esc(s.about)}</textarea>
                <div class="hint">Helps the tutor make small talk relevant to you. Stored only in this browser.</div></div>

            <div class="cv-field"><label for="cv-wait">Pause before the tutor replies</label>
                <div class="cv-speed"><input type="range" id="cv-wait" min="1" max="4" step="0.25" value="${(s.waitMs / 1000)}"><span class="val" id="cv-wait-val">${(s.waitMs / 1000).toFixed(2)} s</span></div>
                <div class="hint">How long you can stay silent before your turn ends. Raise it if you get cut off while thinking.</div></div>
            <div class="cv-field"><label><input type="checkbox" id="cv-beep" ${s.beep ? 'checked' : ''}> Beep when the microphone opens</label></div>

            <div style="text-align:center;margin:22px 0;"><button class="cv-btn-big" id="cv-save">Save</button></div>
            <div id="cv-save-msg"></div>

            <div class="cv-field"><label>Azure free tier this month (estimated in this browser)</label>
                <div class="cv-usage">Listening: ${Math.round(u.stt / 60)} of ${FREE_STT_SECONDS / 60} minutes</div><div class="cv-bar"><div style="width:${sttPct}%"></div></div>
                <div class="cv-usage">Voice: ${Math.round(u.tts / 1000)}k of ${FREE_TTS_CHARS / 1000}k characters</div><div class="cv-bar"><div style="width:${ttsPct}%"></div></div>
                <div class="hint">An estimate from this browser only, counted by calendar month. Azure's own figure (portal → Metrics) is the authoritative one.</div></div>
        </div>`;

        document.querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => {
            const inp = document.getElementById(b.dataset.toggle); const show = inp.type === 'password';
            inp.type = show ? 'text' : 'password'; b.textContent = show ? 'Hide' : 'Show';
        });
        $('#cv-wait').oninput = () => { $('#cv-wait-val').textContent = Number($('#cv-wait').value).toFixed(2) + ' s'; };
        $('#cv-sback').onclick = renderHome;

        $('#cv-loadvoices').onclick = async () => {
            const key = $('#cv-azkey').value.trim(), region = $('#cv-region').value.trim().toLowerCase();
            const msg = $('#cv-voice-msg');
            if (!key || !region) { msg.innerHTML = '<div class="cv-warn">Enter the Azure key and region first.</div>'; return; }
            msg.innerHTML = '<span class="cv-spin"></span>Loading voices…';
            try {
                const voices = await listVoices(key, region);
                if (!voices.length) throw new Error('No Italian voices were returned for this region.');
                voices.sort((a, b) => (a.hd - b.hd) || (a.multi - b.multi) || a.localName.localeCompare(b.localName));
                const cur = $('#cv-voice').value;
                let def = cur && voices.find(v => v.shortName === cur);
                if (!def) def = voices.find(v => !v.hd && !v.multi && v.gender === 'female') || voices[0];
                $('#cv-voice').innerHTML = voices.map(v => `<option value="${esc(v.shortName)}" data-name="${esc(v.localName)}"${v === def ? ' selected' : ''}>${esc(v.localName)}${v.gender ? ' (' + v.gender + ')' : ''}${v.hd ? ' · HD' : ''}${v.multi ? ' · multilingual' : ''}</option>`).join('');
                msg.innerHTML = `<div class="cv-ok">✓ Azure key works. ${voices.length} Italian voices found — press ▶ Listen to try one.</div>`;
            } catch (e) {
                msg.innerHTML = `<div class="cv-err">${esc(/401|auth/i.test(e.message) ? 'Azure rejected the key or region. Check both.' : e.message)}</div>`;
            }
        };
        $('#cv-preview').onclick = async () => {
            const opt = $('#cv-voice').selectedOptions[0];
            const msg = $('#cv-voice-msg');
            if (!opt || !opt.value) { msg.innerHTML = '<div class="cv-warn">Load the voices and pick one first.</div>'; return; }
            const name = opt.dataset.name || '';
            msg.innerHTML = '<span class="cv-spin"></span>Preparing the sample…';
            try {
                const a = await synthesize(`Ciao! Sono ${name}. Ti va di fare quattro chiacchiere in italiano?`,
                    { azureKey: $('#cv-azkey').value.trim(), region: $('#cv-region').value.trim().toLowerCase(), voice: opt.value });
                msg.innerHTML = '';
                await playUrl(a.url, a.speed); URL.revokeObjectURL(a.url);
            } catch (e) { msg.innerHTML = `<div class="cv-err">${e.quota ? QUOTA_HTML : esc(e.message)}</div>`; }
        };
        $('#cv-testclaude').onclick = async () => {
            const msg = $('#cv-claude-msg');
            const key = $('#cv-clkey').value.trim();
            if (!key) { msg.innerHTML = '<div class="cv-warn">Paste the Claude API key first.</div>'; return; }
            msg.innerHTML = '<span class="cv-spin"></span>Testing…';
            const prevKey = store.get('claudeKey', ''), prevModel = store.get('model', MODELS[0].id);
            store.set('claudeKey', key); store.set('model', $('#cv-model').value);
            try {
                const j = await claudeCall({ model: $('#cv-model').value, max_tokens: 30, messages: [{ role: 'user', content: 'Rispondi solo con: Ciao Joe, funziona!' }] });
                const t = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join(' ');
                msg.innerHTML = `<div class="cv-ok">✓ Claude works: “${esc(t.trim())}”</div>`;
            } catch (e) { msg.innerHTML = `<div class="cv-err">${esc(claudeErrorText(e))}</div>`; }
            finally { store.set('claudeKey', prevKey); store.set('model', prevModel); }
        };
        $('#cv-save').onclick = () => {
            const opt = $('#cv-voice').selectedOptions[0];
            store.set('azureKey', $('#cv-azkey').value.trim());
            store.set('region', $('#cv-region').value.trim().toLowerCase() || 'westeurope');
            store.set('claudeKey', $('#cv-clkey').value.trim());
            store.set('model', $('#cv-model').value);
            if (opt && opt.value) { store.set('voice', opt.value); store.set('voiceName', opt.dataset.name || ''); }
            store.set('name', $('#cv-name').value.trim());
            store.set('about', $('#cv-about').value.trim());
            store.set('waitMs', Math.round(Number($('#cv-wait').value) * 1000));
            store.set('beep', $('#cv-beep').checked);
            const s2 = settings();
            const missing = [!s2.azureKey && 'Azure key', !s2.claudeKey && 'Claude key', !s2.voice && 'voice'].filter(Boolean);
            $('#cv-save-msg').innerHTML = missing.length
                ? `<div class="cv-warn">Saved. Still missing: ${missing.join(', ')}.</div>`
                : `<div class="cv-ok" style="text-align:center">✓ Saved. <button class="cv-btn-small" id="cv-go">Go to Conversazione →</button></div>`;
            const go = $('#cv-go'); if (go) go.onclick = renderHome;
        };
    }

    function renderSession() {
        const s = settings();
        area().innerHTML = `<div class="cv-wrap">
            <div class="cv-top">
                <div class="cv-status idle" id="cv-status"><span class="cv-dot"></span><span id="cv-status-text">Getting ready…</span></div>
                <div class="cv-row"><button class="cv-btn-alt cv-btn-small" id="cv-pause">⏸ Pausa</button><button class="cv-btn-danger cv-btn-small" id="cv-end">■ Termina</button></div>
            </div>
            <div class="cv-sub" style="margin-bottom:8px">Argomento: <strong>${esc(st.topic.label)}</strong>${st.topic.news && st.topic.news.url ? ` · <a href="${esc(st.topic.news.url)}" target="_blank" rel="noopener" style="color:var(--accent-primary)">read the story</a>` : ''}</div>
            ${st.notice ? `<div class="cv-note">${st.notice}</div>` : ''}
            ${speedControl('cv-speed-live')}
            <div class="cv-tutor" id="cv-tutor"><div class="cv-tutor-name">${esc(s.voiceName || 'Tutor')}</div><div class="cv-hidden-hint">…</div></div>
            <div class="cv-live" id="cv-live"></div>
            <div id="cv-msg"></div>
            <div id="cv-cards"></div>
        </div>`;
        bindSpeed('cv-speed-live');
        $('#cv-pause').onclick = () => { if (st.paused) resumeSession(); else pauseSession(null); };
        $('#cv-end').onclick = endSession;
    }
    function updatePauseBtn() {
        const b = $('#cv-pause'); if (!b || !st) return;
        b.textContent = st.paused ? '▶ Riprendi' : '⏸ Pausa';
    }

    const PHASE_TEXT = {
        idle: 'Ready', starting: '⏳ Opening the microphone…', listening: '🎙️ Ti ascolto… (your turn)',
        thinking: '💭 Sto pensando…', speaking: '🔊 Sto parlando…', paused: '⏸ In pausa', drill: '🎯 Leggi la frase ad alta voce…', error: '⚠️ Problem — see below'
    };
    function setPhase(p) {
        if (!st) return;
        st.phase = p;
        const el = $('#cv-status'); if (!el) return;
        el.className = 'cv-status ' + p;
        $('#cv-status-text').textContent = PHASE_TEXT[p] || p;
        updatePauseBtn();
    }

    function renderTutor() {
        const box = $('#cv-tutor'); if (!box || !st.tutor) return;
        const s = settings();
        box.innerHTML = `<div class="cv-tutor-head"><div class="cv-tutor-name">${esc(s.voiceName || 'Tutor')}</div>
            <div class="cv-row"><button class="cv-btn-small" id="cv-repeat">🔁 Ripeti</button>
            <button class="cv-btn-alt cv-btn-small" id="cv-text">${st.textShown ? '🙈 Nascondi testo' : '📝 Testo'}</button>
            ${st.textShown ? `<button class="cv-btn-alt cv-btn-small" id="cv-en">${st.enShown ? 'Hide English' : '🇬🇧 English'}</button>` : ''}</div></div>
            ${st.textShown
                ? `<div class="cv-tutor-text">${esc(st.tutor.it)}</div>${st.enShown ? `<div class="cv-tutor-en">${esc(st.tutor.en)}</div>` : ''}`
                : `<div class="cv-hidden-hint">Listen first — press 📝 Testo if you need to read it.</div>`}`;
        $('#cv-repeat').onclick = replayTutor;
        $('#cv-text').onclick = () => { st.textShown = !st.textShown; if (!st.textShown) st.enShown = false; renderTutor(); };
        const en = $('#cv-en'); if (en) en.onclick = () => { st.enShown = !st.enShown; renderTutor(); };
    }

    function scoreBox(label, v, sub) {
        return `<div class="cv-score ${scoreClass(v)}"><div class="n">${fmtScore(v)}</div><div class="l">${esc(label)}</div>${sub ? `<div class="l" style="text-transform:none">${esc(sub)}</div>` : ''}</div>`;
    }

    function renderTurnCard(turn, idx) {
        const wrap = $('#cv-cards'); if (!wrap) return;
        const fb = turn.fb, p = turn.pron;
        const card = document.createElement('div');
        card.className = 'cv-card';
        const corr = fb && fb.corrections && fb.corrections.length
            ? `<ul class="cv-corr">${fb.corrections.map(c => `<li><span class="said">${esc(c.said)}</span> → <span class="better">${esc(c.better)}</span><span class="why">${esc(c.why_en)}</span></li>`).join('')}</ul>` : '';
        const showDrill = fb && fb.corrected_it;
        card.innerHTML = `
            <div class="cv-said">🗣️ <strong>Hai detto:</strong> “${esc(turn.text)}”</div>
            <div class="cv-scores">
                ${scoreBox('Accuratezza', fb ? fb.accuracy : null, 'grammar & words')}
                ${scoreBox('Pronuncia', p ? p.pron : null, p ? 'pronunciation' : 'not available')}
                ${scoreBox('Fluidità', p ? p.flu : null, 'fluency')}
            </div>
            ${fb ? `<div class="cv-fb">${esc(fb.summary_en)}</div>` : ''}
            ${corr}
            ${fb && fb.corrected_it && fb.corrections && fb.corrections.length ? `<div class="cv-fb">✅ <strong>Better:</strong> ${esc(fb.corrected_it)}</div>` : ''}
            ${p && p.weak.length ? `<div class="cv-fb">Words to practise: <div class="cv-chips">${p.weak.map(w => `<span class="cv-chip">${esc(w.w)} ${Math.round(w.s)}</span>`).join('')}</div></div>` : ''}
            ${!p ? `<div class="cv-note">Azure didn't score pronunciation for this reply. Use 🎯 below to score a sentence you read aloud.</div>` : ''}
            ${showDrill ? `<div class="cv-drill"><div><strong>Pronunciation practice</strong> — say the correct version:</div>
                <div class="sent">${esc(fb.corrected_it)}</div>
                <div class="cv-row"><button class="cv-btn-alt cv-btn-small" data-hear="${idx}">🔊 Listen</button><button class="cv-btn-small" data-drill="${idx}">🎯 Try it (scored)</button></div>
                <div id="cv-drill-${idx}" style="margin-top:10px"></div></div>` : ''}`;
        wrap.prepend(card);
        const h = card.querySelector('[data-hear]'); if (h) h.onclick = () => hearSentence(idx);
        const d = card.querySelector('[data-drill]'); if (d) d.onclick = () => drillSentence(idx);
    }

    function showSessionError(html, micProblem, canRetry) {
        if (!st) return;
        setPhase('error');
        const box = $('#cv-msg'); if (!box) return;
        box.innerHTML = `<div class="cv-err">${html}<div class="cv-row" style="margin-top:10px">
            ${canRetry ? '<button class="cv-btn-small" id="cv-retry">↻ Try again</button>' : ''}
            ${micProblem ? '<button class="cv-btn-small" id="cv-relisten">🎙️ Restart microphone</button>' : ''}</div></div>`;
        const r = $('#cv-retry'); if (r) r.onclick = () => { box.innerHTML = ''; const f = st.retry; st.retry = null; if (f) f(); };
        const l = $('#cv-relisten'); if (l) l.onclick = async () => {
            box.innerHTML = '';
            try { st.recognizer.close(); } catch (e) { }
            st.recognizer = makeRecognizer(st.unscriptedPA); st.paused = false; st.micChain = null; st.listening = false;
            startListening();
        };
    }

    function avg(arr) { const a = arr.filter(v => typeof v === 'number' && !isNaN(v)); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }

    const SUMMARY_SCHEMA = {
            type: 'object',
            properties: {
                strengths_en: { type: 'string', description: 'One or two sentences on what the learner did well, specific to this session.' },
                focus_en: { type: 'array', items: { type: 'string' }, description: '2–3 specific things to work on next time, each one short, with a tiny Italian example.' },
                tip_it: { type: 'string', description: 'One short encouraging sentence in simple Italian.' }
            },
            required: ['strengths_en', 'focus_en', 'tip_it'],
            additionalProperties: false
    };

    function renderSummary(sess) {
        const turns = sess.turns;
        const acc = avg(turns.map(t => t.fb && t.fb.accuracy));
        const pron = avg(turns.map(t => t.pron && t.pron.pron));
        const flu = avg(turns.map(t => t.pron && t.pron.flu));
        const mins = Math.max(1, Math.round((Date.now() - sess.started) / 60000));
        const corrections = [];
        const seenCorr = new Set();
        turns.forEach(t => (t.fb && t.fb.corrections || []).forEach(c => {
            const k = (String(c.said) + '→' + String(c.better)).toLowerCase().trim();
            if (!seenCorr.has(k)) { seenCorr.add(k); corrections.push(c); }
        }));
        const weakCount = {};
        turns.forEach(t => (t.pron && t.pron.weak || []).forEach(w => { const k = String(w.w).toLowerCase(); weakCount[k] = (weakCount[k] || 0) + 1; }));
        const weakList = Object.keys(weakCount).sort((a, b) => weakCount[b] - weakCount[a]).slice(0, 10);

        const hist = store.get('history', []);
        if (turns.length) {
            hist.push({ date: new Date().toISOString(), topic: sess.topic.label, turns: turns.length, acc, pron, flu, mins });
            store.set('history', hist.slice(-50));
        }
        const prev = hist.slice(-6, turns.length ? -1 : undefined).reverse();
        const u = usageNow();

        area().innerHTML = `<div class="cv-wrap">
            <div class="cv-title">📊 Riepilogo</div>
            <div class="cv-sub">${esc(sess.topic.label)} · ${mins} min · ${turns.length} ${turns.length === 1 ? 'reply' : 'replies'}</div>
            ${turns.length ? `<div class="cv-sum-grid">${scoreBox('Accuratezza', acc)}${scoreBox('Pronuncia', pron)}${scoreBox('Fluidità', flu)}</div>` : '<div class="cv-note">No replies were recorded in this session.</div>'}
            <div id="cv-sum-ai"></div>
            ${corrections.length ? `<h3 style="margin-top:20px;color:var(--accent-primary)">Corrections from this session</h3>
                <ul class="cv-corr">${corrections.slice(0, 12).map(c => `<li><span class="said">${esc(c.said)}</span> → <span class="better">${esc(c.better)}</span><span class="why">${esc(c.why_en)}</span></li>`).join('')}</ul>` : ''}
            ${weakList.length ? `<h3 style="margin-top:20px;color:var(--accent-primary)">Words to practise saying</h3><div class="cv-chips">${weakList.map(w => `<span class="cv-chip">${esc(w)}</span>`).join('')}</div>` : ''}
            ${prev.length ? `<h3 style="margin-top:20px;color:var(--accent-primary)">Previous sessions</h3>
                <ul class="cv-list">${prev.map(h => `<li>${new Date(h.date).toLocaleDateString('it-IT')} — ${esc(h.topic)}: accuratezza ${fmtScore(h.acc)}, pronuncia ${fmtScore(h.pron)}, fluidità ${fmtScore(h.flu)}</li>`).join('')}</ul>` : ''}
            <div class="cv-usage" style="margin-top:16px">Azure free tier this month (estimated): ${Math.round(u.stt / 60)} of ${FREE_STT_SECONDS / 60} listening minutes used.</div>
            <div class="cv-controls"><button class="cv-btn-big" id="cv-again">🎙️ Nuova conversazione</button><button class="cv-btn-alt cv-btn-big" id="cv-home">← Back to games</button></div>
        </div>`;
        $('#cv-again').onclick = () => { st = null; renderHome(); };
        $('#cv-home').onclick = () => { st = null; if (typeof backToModes === 'function') backToModes(); };

        if (turns.length >= 2) {
            const box = $('#cv-sum-ai');
            box.innerHTML = '<div class="cv-note"><span class="cv-spin"></span>Writing your feedback…</div>';
            const transcript = turns.map((t, i) => `${i + 1}. Learner: "${t.text}"` + (t.fb ? ` | accuracy ${t.fb.accuracy}; corrections: ${(t.fb.corrections || []).map(c => `${c.said} → ${c.better}`).join('; ') || 'none'}` : '') + (t.pron ? ` | pronunciation ${Math.round(t.pron.pron)}, fluency ${Math.round(t.pron.flu)}${t.pron.weak.length ? ', weak words: ' + t.pron.weak.map(w => w.w).join(', ') : ''}` : '')).join('\n');
            claudeCall({
                model: settings().model, max_tokens: 3000,
                output_config: { effort: 'medium', format: { type: 'json_schema', schema: SUMMARY_SCHEMA } },
                messages: [{ role: 'user', content: `You are an Italian tutor. Here is a B1 learner's spoken practice session (their replies, transcribed automatically, with scores). Write a short end-of-session report.\n\n${transcript}` }]
            }).then(j => {
                const r = readJson(j); if (!r || !r.strengths_en) throw new Error('no summary');
                box.innerHTML = `<div class="cv-card"><div class="cv-fb">👍 ${esc(r.strengths_en)}</div>
                    <div class="cv-fb"><strong>Next time, focus on:</strong><ul class="cv-list">${(r.focus_en || []).map(f => `<li>${esc(f)}</li>`).join('')}</ul></div>
                    <div class="cv-fb" style="color:var(--accent-secondary);font-weight:700">🇮🇹 ${esc(r.tip_it)}</div></div>`;
            }).catch(() => { box.innerHTML = ''; });
        }
    }

    // ------------------------------------------------------------------ public entry point
    window.initConversazione = function () { injectStyles(); st = null; renderHome(); };
    window.addEventListener('beforeunload', () => { if (st && st.recognizer) { try { st.recognizer.close(); } catch (e) { } } });
})();
