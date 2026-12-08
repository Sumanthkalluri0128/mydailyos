# Keeping web and phone in step
Put these next to `mydailyos-web/` and `flexfit-mobile/` (unzipped folders), as a `tools/` folder, then from that parent folder:

    node tools/checkSharedFiles.mjs   # shared drawing, training maths, photo map and photo files are identical
    node tools/checkApiParity.mjs     # every /api path a client calls exists on the server
    # after changing mydailyos-web/client/src/data/exerciseImages.js:
    cd flexfit-mobile && node tools/syncExerciseImages.mjs

## Two `tools/` folders (on purpose)
`mydailyos-web/tools/` (this folder) is for the **standalone** layout, where you unzip only the web project. `tools/` at the repo root (kept in the repo as `repo-root-tools/`) is for the **repo layout**, where `mydailyos-web/`, `flexfit-mobile/`, `tools/` and `packages/` sit side by side; use that one when both projects are present, and it also holds the art generators and `checkStoreReady.mjs`. Tools that exist in both must behave the same: the only allowed difference is a layout-dependent folder path (today only in `i18n.js`). `node tools/checkToolTwins.mjs` (CI job "Web and phone stay in step") fails when one copy is edited and the other is not. After changing a shared tool, copy the change to the other folder.
