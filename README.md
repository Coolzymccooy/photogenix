<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/drive/1bHjHI-FhtXpmPa3qz3pQ1CZlJ8FFCwS0

## Run Locally

**Prerequisites:**  Node.js


- Vite: http://localhost:3080
- Backend: http://localhost:5051
- Health: http://localhost:5051/api/health

1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Licences

PhotoGenix is a paid, closed-source product, so everything it ships must allow that. `npm run licences` checks
npm production packages, the Rust crates in the desktop app and WASM engine, and every AI model file against
`licences/policy.json` (models are listed in `licences/models.json`). `npm test` runs the same check. Never add a
GPL, AGPL, research-only or non-commercial dependency or model; an exception needs its reason and duty recorded in
the policy file.
