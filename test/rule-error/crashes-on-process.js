/**
 * A custom rule that always throws on a process, so the tests can check how
 * camunda-lint counts and labels a rule that crashes (bpmnlint's 'rule-error').
 */
module.exports = function () {
  function check(node) {
    if (node.$type === 'bpmn:Process') {
      throw new Error('This rule crashes on purpose');
    }
  }

  return { check };
};
