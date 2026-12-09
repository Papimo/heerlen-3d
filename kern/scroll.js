// Zuid-Limburg 3D — kern/scroll.js: alleen de nabewerking opnieuw (scène hergebruikt).
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// Fase 3 (v0.23): scrollend tekenen bij iso-pannen (perf-08, rtC verschoven kopiëren + stroken) en de WebGL-post-ketting (rtA/rtB, cache rtK) zijn weg.
// Terug in TSL alleen als ?bench hapering bij pannen toont.
function runPosts() { gpuDraw(false); } // kern/toetsen.js: tik met alleen postDirty → scène-pass overgeslagen (kern/post.js gpuPipe)
