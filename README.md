# Coloring Book

Run `node coloring-game/serve.mjs` from the workspace and open [the game](http://127.0.0.1:8080/). From inside the game folder, use `node serve.mjs`. The game also runs on any static web host that serves this folder. The SVG catalog and canvas need an HTTP origin.

- The green triangle opens the last drawing. The rainbow book opens the saved gallery.
- The four tools are crayon, paint brush, bucket, and eraser. The size slider controls the crayon, brush, and eraser. The bucket fills enclosed areas of the original line art.
- On the first visit, the pointing glove guides the bucket, crayon, and page arrows. Finishing the guide or turning away early keeps it from appearing again in that browser.
- The purple Undo button to the right of the size slider reverses the last stroke or fill.
- Pinch with two fingers on the picture to zoom up to 3×. Move both fingers together to look around while zoomed in. Turning the page restores the full view.
- Drawings and the sound preference stay in the current browser. Browsers start the music after the first interaction.

The drawing catalog uses the supplied SVGs. See [assets/index.json](assets/index.json) for source and license information.
