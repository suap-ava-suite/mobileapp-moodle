'use strict';

const { patchPlugin } = require('./patch-inappbrowser-layout.cjs');
const { publishIfrnLanguagePack } = require('./copy-ifrn-language-pack.cjs');

module.exports = context => {
    const root = context.opts.projectRoot;
    patchPlugin(root);
    publishIfrnLanguagePack(root, context.opts.cordova?.platforms ?? context.opts.platforms);
};
