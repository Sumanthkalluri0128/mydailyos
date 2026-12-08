# Sticker pipeline
The nine companions are ORIGINAL art, drawn by `repo-root-tools/art/make_companions.py` and `make_scenes.py` (Pillow, no third-party characters).
They are simple placeholders: an illustrator can replace any file under `client/public/stickers/<who>/` or `public/scenes/` (same file names) without touching code.
- `python3 repo-root-tools/art/make_companions.py out` then `python3 repo-root-tools/art/make_scenes.py out` regenerate everything.
- `audit_stickers.py` flags stickers that are cut off, tiny or mostly empty; its result goes in `stickerBlocklist.json` (empty for the shipped art).
The old sticker-sheet scripts were removed together with the third-party art they processed.
