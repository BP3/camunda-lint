/**
 * A custom rule that needs a package from npm, listed in the package.json next to it.
 * camunda-lint installs it at lint time (BPMN_RULES_PATH + package.json).
 */
const isNumber = require('is-number');

module.exports = function () {
  function check(node, reporter) {
    if (node.$type === 'bpmn:Process') {
      reporter.report(node.id, `Loaded is-number from the custom rule dependencies: isNumber(7) is ${isNumber(7)}`);
    }
  }

  return { check };
};
