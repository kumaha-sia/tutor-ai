// Metro config. keep_classnames is required: Expo web modules register
// themselves by class name (registerWebModule), and default minification
// strips those names, crashing the web bundle at startup.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.transformer.minifierConfig = {
  keep_classnames: true,
  keep_fnames: true,
};

module.exports = config;
