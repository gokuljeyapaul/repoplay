# RepoPlay design rules

RepoPlay lives inside GitHub's pages, so it should look like part of GitHub, not like something pasted on top.

## Look

- **GitHub's own colours.** The page script reads GitHub's colour variables (`--bgColor-muted`, `--fgColor-default`, `--button-primary-bgColor-rest`, …) and hands them to the player, so it follows light, dark and the other GitHub themes. Fallbacks are GitHub's light and dark defaults. The player checks each value is a colour before using it.
- **GitHub's type.** The same system font stack at 14 px; 12 px for secondary text; tabular numbers for times.
- **One card.** A 1 px border, 6 px corners, the muted surface colour. Loading, playing and error states share the card, and its height stays the same between loading and ready, so nothing jumps.
- **One accent.** The round play button and the progress bar use GitHub's primary button green; download progress uses its accent blue; errors use its danger red with a warning sign, never colour alone.
- **The Play pill** beside links matches GitHub's small default button: 24 px tall, rounded, with a green play triangle. For video it reads "Close" while its player is open.
- **Audio from a link plays in place**: the pill becomes a 26 px control in the same spot (pause or play in green, stop in red, the time, a thin progress line along its bottom edge). Stop, Escape, or reaching the end turns it back into the pill. Nothing else on the page moves.
- **Video from a link** starts at once (pressing Play asked for it), has a red stop beside its play button that closes it, and closes when the video ends. A file page's own player waits for play and has no stop. It goes below the rest of the line, never in the middle of a sentence; up to 640 px wide. In a table, such as a folder list, it goes in a row of its own under the link's row: table rows have a fixed height, and anything taller would spill over the rows below.
- **One sound at a time**: starting any player or control pauses the others.
- **Light or dark** comes from the page's real background; a transparent one is ignored and the system setting decides.
- **A video file with only sound** shows no black screen, just the control bar.
- **Video** keeps its shape, up to 480 px tall, and is never enlarged past twice its own size.
- **Narrow widths** (under 420 px): the name gets the first line, the time moves beside the seek bar, speed and file type go; under 360 px mute and total time go too.

## Words

Plain and short. "Couldn’t load this file: not found, or you don’t have access." For a raw link: "not found, or the link has expired". Not "Error 404". Sizes as "6 KB", "7.7 MB"; loading as "41% · 7.7 MB". Clips under 10 seconds show tenths ("0:00.8").

## Checked by the browser tests (`tests/e2e/repoplay.spec.mjs`)

- Text contrast at least 4.5:1 (WCAG 2.2 AA), light and dark, in the player and the Play pill.
- Every button and the seek bar at least 24×24 px.
- A visible focus ring; everything works from the keyboard (Tab into the player; Space or K plays, arrows step 5 s, M mutes).
- The player takes the page's theme colours, light and dark.
- Each frame is exactly as tall as its player; a small video is not blown up.

What tests can't judge, a person does: by watching the demo video and looking at the store screenshots before a release.
