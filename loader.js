(function () {
  "use strict";
  if (window.__tceHelperLoaded) return;
  try {
    var fs = require("fs"), path = require("path");
    var base = window.rootPath || __dirname;
    var file = path.resolve(base, "../../mods/tce-local-achievement-helper/helper.js");
    if (!fs.existsSync(file)) return;
    var script = document.createElement("script");
    script.src = require("url").pathToFileURL ? require("url").pathToFileURL(file).href : "file:///" + file.replace(/\\/g, "/");
    script.onerror = function () { console.warn("Achievement Helper could not load; game continues without panel."); };
    window.__tceHelperLoaded = true;
    document.head.appendChild(script);
  } catch (error) { console.warn("Achievement Helper loader:", error); }
}());
