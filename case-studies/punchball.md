# Punchball

> A 1v1 Arena Fighter Built with Artisan

## Links

- [Live Demo](https://ducklin.de/projects/punchball/)
- [Case Study (HTML)](https://ducklin.de/case-studies/punchball.html)
- [Case Study (Markdown)](https://ducklin.de/case-studies/punchball.md)

## Project Overview

Punchball is a fast 1v1 arena fighter that runs entirely in the browser. Two players on opposite sides of an arena punch a shared ball back and forth, trying to smash through the other side's segmented goal wall. Every hit speeds the ball up and damages the wall, so rallies escalate until a wall breaks and a point is scored. The first to 11 points, with a two-point lead by default, wins the match.

Punchball is built with [Artisan](https://ducklin.de/artisan.html), my custom web-first game engine. Under the hood the game is split into a pure simulation and a renderer provided by the engine. The simulation is deterministic fixed-point code running at a fixed 60 Hz, with no floating point and no rendering in it, which makes matches reproducible and is the foundation for online play. The renderer is a custom WebGPU pipeline built on Artisan's 2D rendering, with WGSL shaders for the faceted background, glowing players and ball, trails, particles, screen effects, and the arena HUD frame.

Punchball can be played locally against an AI opponent in three difficulty levels, with a second player on keyboard, gamepad, or touch. Online matches run over WebRTC peer-to-peer connections with rollback netcode on top of the deterministic simulation, using a small Cloudflare Worker for room signaling. Match rules such as points to win, ball speed and damage, wall regeneration, and gravity can be tuned freely or picked from presets like Turbo, One-Shot, and Zero-G.

## Tech Stack

- Artisan (custom game engine)
- JavaScript
- WebGPU
- WGSL
- WebRTC
- Cloudflare Workers

## Key Features

- **Deterministic simulation:** fixed-point 60 Hz sim with no floating point, so local and online matches play out identically on both machines.
- **Built with Artisan:** the game runs on my custom web-first engine Artisan, using its WebGPU 2D rendering pipeline and hand-written WGSL shaders for the faceted background, players, ball, trails, particles, and screen effects.
- **Punch physics:** every punch launches the ball, hits get faster and deal more damage, and a hit-stop effect sells the impact.
- **Local play:** AI opponents in Easy, Normal, and Hard, or a second player on gamepad or touch devices.
- **Online matches:** host a room or join by code, with rollback netcode over a WebRTC data channel, relay fallback, and a live AI attract demo running behind the menu.
- **Tunable rules:** points to win, win-by-two, ball speed, ball damage, wall regeneration, and gravity, plus presets like Standard, Turbo, One-Shot, Zero-G, and Endless.

## Platform & Device Support

Supported devices: desktop, mobile
