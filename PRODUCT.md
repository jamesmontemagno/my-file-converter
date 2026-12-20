# Product

<!-- impeccable:product-schema 1 -->

## Platform

Website for the Windows and Mac desktop apps, with an optional browser converter

## Users

Primary users are everyday people who need to convert a file quickly and safely without needing
technical media knowledge. This audience is inferred from the existing product and current redesign
request because no user interview response was available.

## Product Purpose

Help people see how LocalMorph converts images, audio, and video on their computer, check the
requirements, and get the right desktop app from its official store.

## Positioning

The Windows and Mac apps process files locally without uploading them to a conversion server.
The website highlights the desktop apps and explains setup. The web converter at `#/app`
processes files in the browser or through an optional LocalMorph Bridge on the same device.

## Operating Context

Visitors can compare screenshots and requirements on any device. People who already have the
app can read the guide, review privacy details, or find support.

## Capabilities and Constraints

- A static React, TypeScript, and Vite site hosted on GitHub Pages.
- Windows 10 version 2004 or later: install FFmpeg and FFprobe separately via Tools.
- macOS 15 or later on Apple Silicon: FFmpeg and FFprobe are included.
- Available formats depend on the platform, source, and installed tools and codecs.

## Brand Commitments

The product name is LocalMorph. The voice should be direct, calm, privacy-forward, and free of
unsubstantiated performance or security claims.

## Evidence on Hand

- Existing product logo: `src/Logo.tsx`.
- App previews: `public/media/localmorph-windows.webp` and `public/media/localmorph-mac.webp`,
  resized from the first Windows and Mac screenshots in the Store kits.
- No customer testimonials, performance benchmarks, pricing data, or third-party validation may be
  fabricated.

## Product Principles

- Make the safe, local path obvious before explaining implementation details.
- Help users act quickly without hiding advanced capability.
- Explain platform differences plainly and truthfully.
- Keep both Store links available regardless of the visitor's device.

## Accessibility & Inclusion

Use semantic controls, keyboard-accessible navigation, visible focus states, readable contrast, and
responsive layouts for narrow screens.
