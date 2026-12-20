# LocalMorph Design System

## Visual Thesis

Show LocalMorph running on a desktop, not a simulated upload form. Pair the two Store links with
real app captures so people can recognize their platform and see the workspace before installing.

## Color Roles

- `--lm-ink`: deep ink for primary type and structural lines.
- `--lm-blue`: primary action, links, and local-processing emphasis.
- `--lm-paper`: cool, quiet foundation for the persuasive landing surface.
- `--lm-line`: thin structural separators for cards, panels, and grouped information.

The guide and legal pages use the same cool-paper field as the landing page, with deep-ink
headings and a narrower reading column.

## Typography

Use short, bold sans-serif headings and labels. Use the system UI
stack for explanatory copy. Display headings are dense, high-weight, and short; body copy is
plain-language, spacious, and bounded to a readable measure.

## Components

- **App preview:** A platform switch selects one genuine screenshot without moving the layout.
- **Store links:** Keep Windows and Mac together, with the detected desktop platform first.
- **Features:** Pair a small line icon with a concrete task and a brief explanation.

## Layout and Motion

Keep downloads and the app preview in the first viewport on desktop. Stack columns on smaller
screens. The launch film plays only on request and includes captions and a transcript.

## Accessibility

Maintain semantic controls, visible `:focus-visible` outlines, high-contrast ink on paper, and
text alternatives for app previews. Expose the selected platform to assistive technology.
