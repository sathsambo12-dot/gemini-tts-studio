# Gemini TTS Studio

A full-featured web application for **Gemini 3.8 Text-to-Speech** (`gemini-3.8-flash-tts` and `gemini-3.8-flash-lite-tts`) built with Express, React, Vite, and the official `@google/genai` SDK.

## Features

- **Single-Speaker & Multi-Speaker Dialogue**: Supports native 2-speaker Gemini dialogue and automatic PCM stitching for 3+ speakers or custom designed voices.
- **Voice Selection & Extended Library**: 30 prebuilt studio voices plus searchable Extended Voice Library (`GET /v1beta/voices`).
- **Voice Design & Remix Studio**: Generate custom `voice_...` personas from natural-language descriptions (and remix prebuilt voices) with instant audio preview.
- **Expressive Controls**: Turn-level delivery `style`, speaking pace presets, and one-click inline vocal tags (`<short pause>`, `<laugh>`, `<sigh>`, `<whispers>`, etc.).
- **File Import**: Drag-and-drop or upload `.txt`, `.md`, `.srt`, `.vtt`, `.csv`, `.docx`, and `.pdf` files, plus a `Speaker: line` dialogue script parser.
- **Studio Audio Player & Export**: Built-in playback with `0.5x`–`2.0x` speed control, session clip history, and export to **WAV** (lossless 24 kHz PCM) or **MP3**.

## Setup & Run

1. Copy `.env.example` to `.env` and add your `GEMINI_API_KEY` (or enter it in the **Set API Key** modal in the UI):
   ```bash
   cp .env.example .env
   ```
2. Build and start the app:
   ```bash
   npm run build
   npm start
   ```
   Then open `http://localhost:3001`.

For development with hot reload:
```bash
npm run dev
```
