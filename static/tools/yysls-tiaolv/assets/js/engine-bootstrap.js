(function () {
    "use strict";

    window.YYSLS_ACTIVE_ENGINE = "q7";
    window.YYSLS_ENGINE_MANIFEST = Object.freeze({
        q7: Object.freeze({ id: "q7", label: "Q7 原版", wasmHash: "c05cadbe8cee1205be51f7b0d18d60c39777f0bd81b7b2861ddd169534ca387a" })
    });

    window.YYSLSWriteEngineScripts = function () {
        const scripts = [
            "assets/engines/q7/generated-calc-strings.js?v=202611241542",
            "assets/engines/q7/generated-calc-metadata.js?v=202611241542",
            "assets/engines/q7/q7-app-config.js?v=202611241542",
            "assets/engines/q7/excel-runtime.js?v=202611241542"
        ];
        document.write(scripts.map(src => `<script src="${src}"><\/script>`).join(""));
    };
}());
