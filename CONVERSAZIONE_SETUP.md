# 🎙️ Conversazione — one-time setup

Conversazione is a spoken, hands-free conversation with a B1-level Italian tutor.
It needs **Google Chrome**, a microphone (headphones recommended) and two keys:

| Service | What it does | Cost |
|---|---|---|
| Azure Speech (Microsoft) | The natural Italian voice, listening to you, pronunciation scores | Free tier: 5 listening hours and 0.5M voice characters a month. It stops at the limit and never charges you. |
| Claude API (Anthropic) | The tutor's conversation, grammar scoring and corrections | Paid from your Claude plan's monthly API credits, once you've claimed them |

## 1. Azure Speech key (free tier)

1. Sign in at <https://portal.azure.com> (create a free Azure account if you don't have one).
2. **Create a resource** → search for **Speech** → choose Microsoft's Speech service → **Create**.
3. Fill in:
   - **Region:** **West Europe**
   - **Pricing tier:** **Free F0**
   - Any name and resource group you like.
4. **Review + create** → **Create** → **Go to resource**.
5. Open **Keys and Endpoint**. Copy **KEY 1** and note the **Location/Region** (`westeurope`).

Create the resource directly in the Azure portal as above. Resources created through Microsoft Foundry use the paid Standard tier by default.

**If you use up the free allowance:** the game shows a message. To keep going straight away, open your Speech resource → **Pricing tier** → **Standard S0**. Microsoft says the change can take up to a few hours to apply. Otherwise the free allowance resets next month.

## 2. Claude API key

1. On claude.ai, open **Settings → Billing → API credits** and **Link organization**. This puts your plan's monthly API credits into a Claude Console organization.
2. In the Claude Console (<https://platform.claude.com>), open **API keys** → create a key → copy it.

## 3. In the game

1. Open the game → **🎙️ Conversazione** → **⚙️ Settings**.
2. Paste the Azure key, check that the region says `westeurope`, then press **Load voices**. This also checks the key.
3. Pick a voice and press **▶ Listen** to hear it.
4. Paste the Claude key and press **Test**.
5. Optionally add your first name and a line about yourself. Press **Save**.
6. Back on the Conversazione screen, choose a topic and style, set the speed, and press **▶ Inizia**. Allow the microphone when Chrome asks.

Your keys are stored only in this browser (localStorage), never in the game's code or on GitHub.
Every project page under `josephvaleri.github.io` shares that browser storage.

## How a session works

- The tutor speaks, then the microphone opens with a soft beep. Just answer.
- When you stop talking for about 2 seconds (adjustable in Settings), your turn ends.
- 🔁 **Ripeti** (or saying "ripeti") replays the tutor. 📝 **Testo** shows the words, with an English option.
- The speed slider is saved and used every time until you change it.
- After each reply you get **Accuratezza** (grammar and word choice, from Claude), **Pronuncia** and **Fluidità** (from Azure), plus corrections and words to practise.
- 🎯 **Try it** scores your pronunciation of the corrected sentence.
- If you say nothing for 30 seconds, the microphone pauses to save your free minutes.
- **Termina** shows a session summary and your recent history.
