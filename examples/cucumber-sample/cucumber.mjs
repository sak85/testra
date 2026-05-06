/**
 * Cucumber-js ESM configs must use a **default async function** when you define a `default` profile.
 * If you use `export default { default: { ... } }`, Node wraps it so `definitions["default"]` becomes
 * `{ default: { paths, format } }` instead of the profile object — `format` is dropped and only
 * built-in `progress` runs (see cucumber `from_file.js` + `load_configuration.js`).
 */
export default async () => ({
  default: {
    paths: ["features/**/*.feature"],
    import: ["features/step_definitions/**/*.js"],
    format: ["progress", "@test-reporter/cucumber-reporter"],
    formatOptions: {
      snippetInterface: "async-await",
    },
  },
});
