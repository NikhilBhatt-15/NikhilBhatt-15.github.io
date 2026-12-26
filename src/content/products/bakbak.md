---
name: Bakbak
tagline: Point your camera at anything. It roasts you in Hindi.
order: 0.5
repo: NikhilBhatt-15/bakbak
kind: web
live: https://bakbak-3ab.pages.dev/
liveNote: 'The Hindi voice is a one-time download of about 75 MB, so open it on Wi-Fi the first time. The photo you take goes to Google Gemini to write the joke.'
badge: New
platform: Web · any browser
language: JavaScript
genre: AI toy · Comedy
poster: { bg: '#07363b', ink: '#fff8e3', accent: '#ffd21f', motif: bakbak }
screenshots:
  - { src: /products/bakbak-home.webp, alt: 'The Bakbak start screen: a Kolhapuri chappal, a pressure cooker and an alarm clock with cartoon faces standing on a pink shelf' }
  - { src: /products/bakbak-cooker.webp, alt: 'Cooker Kumar, a pressure cooker with a face, arms and legs, annoyed about burnt dal' }
  - { src: /products/bakbak-chai.webp, alt: 'Chai Bhaiya, a clay cup of chai who suspects you of seeing green tea' }
  - { src: /products/bakbak-fight.webp, alt: 'A split-screen fight between an alarm clock and a chappal, with the current line in Hindi below' }
usage:
  - 'Tap a character on the shelf to hear it, or **drag one onto another** to start a fight.'
  - 'Open the site and tap **Open camera**, then tap any object. No camera? **Use a photo**, or drop one onto the page.'
  - 'Listen to the roast, then **answer back** by typing or speaking. It stays in character.'
  - 'Tap **Start a fight** and pick a second object. They argue in split screen, and you decide who is right.'
  - 'Tap **Make video** to get a vertical clip with the face, voice and captions, ready to share.'
install:
  - "Clone it and install:\n```bash\ngit clone https://github.com/NikhilBhatt-15/bakbak.git\ncd bakbak\nnpm install\n```"
  - 'Put a free [Gemini API key](https://aistudio.google.com/apikey) in a file called `.dev.vars`, as `GEMINI_API_KEY=your-key`.'
  - 'Run `npm run dev` and open the address it prints. The README covers hosting it free on Cloudflare Pages.'
stack: [JavaScript, Vite, Canvas 2D, Web Audio, Gemini, Piper TTS, ONNX Runtime Web, eSpeak NG, Cloudflare Pages]
---

Your chappal has opinions about you. So does the pressure cooker. Bakbak (बकबक, "blabber")
looks at whatever you point your camera at, gives it a name, a mood and a grudge, and lets it
complain out loud in Hindi. Put two objects together and they fight about whose fault the burnt
dal is.

## Behind the scenes

- **One request, a whole performance.** Gemini gets the photo and returns structured JSON: what the
  object is, where it sits in the frame, its personality, and each sentence with its own mood and
  sound effect. A fight comes back with both endings already written, so picking a winner is instant.
- **Casual, current Hindi.** The prompt pushes everyday Hinglish over textbook Hindi, and sometimes offers
  a couple of current memes from a hand-researched list that switches itself off when it gets old.
- **The shelf has physics.** Characters fall in, squash when they land, watch your pointer, can be thrown
  around, and hop back home.
- **The voice runs on your device.** eSpeak NG turns Hindi text into phonemes and a Piper voice
  model speaks them through WebAssembly, in a background worker. One voice is pitch-shifted to make
  every character sound different.
- **The mouth follows the sound.** Loudness opens it, and the Hindi vowel being spoken sets its shape.
  Eyelids and shoes borrow the object's own colour.
- **Every sound effect is synthesised.** The cooker whistle, the chappal slap and the filmi drum
  sting are made in code, so there is nothing extra to download.
- **Videos are made in the browser.** The same drawing code that fills the screen is recorded with the
  audio into a vertical clip.
- **Built to run free.** The key stays on a small Cloudflare function that limits how often each visitor
  can ask, and a second model takes over when the first hits its limit.

The five characters are cut from public domain photos on Wikimedia Commons by Daderot, Ashish Bhatnagar,
Batholith, Gkm563 and Yoshibay.
