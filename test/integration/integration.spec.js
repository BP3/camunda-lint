/*================================================================================
 =
 = Licensed Materials - Property of BP3 Global
 =
 =  bpmnlint-plugin-bpmn-rules
 =
 = Copyright © BP3 Global Inc. 2026. All Rights Reserved.
 = This software is subject to copyright protection under
 = the laws of the United States, United Kingdom and other countries.
 =
 =================================================================================*/

const { expect } = require('chai');
const { performContainerTest } = require('../helper.js');

function performBpmnChecks(resultContext) {
  it('BPMN: should have lint results with 1 file, no errors or warnings and 2 info', function () {
    expect(resultContext.stdout).to.contain('LINT RESULTS | Files: 1 | Errors: 0 | Warnings: 0 | Info: 2');
  });

  it('BPMN: should have warnings about bpmn diagram: event with default id', function () {
    expect(resultContext.stdout).to.contain('Event has a default id.');
  });

  it('BPMN: should have warnings about bpmn diagram: process has an empty name', function () {
    expect(resultContext.stdout).to.contain('Process has an empty name.');
  });
}

function performBpmnChecksWithCustomRule(resultContext) {
  it('BPMN: should have lint results with 1 file, no errors, 1 warning and 2 info', function () {
    expect(resultContext.stdout).to.contain('LINT RESULTS | Files: 1 | Errors: 0 | Warnings: 1 | Info: 2');
  });

  it('BPMN: should have warnings about bpmn diagram: event with default id', function () {
    expect(resultContext.stdout).to.contain('Event has a default id.');
  });

  it('BPMN: should have warnings about bpmn diagram: process has an empty name', function () {
    expect(resultContext.stdout).to.contain('Process has an empty name.');
  });

  it('BPMN: should have warnings about bpmn diagram: the activity is a manual task', function () {
    expect(resultContext.stdout).to.contain('is a manual task');
  });
}

function performDmnChecks(resultContext) {
  it('DMN: should have lint results with 1 file and no errors nor warnings', function () {
    expect(resultContext.stdout).to.contain('LINT RESULTS | Files: 1 | Errors: 0 | Warnings: 0 | Info: 0');
  });
}

function performDmnChecksWithCustomRule(resultContext) {
  it('DMN: should have lint results with 1 file and no errors and 1 warning', function () {
    expect(resultContext.stdout).to.contain('LINT RESULTS | Files: 1 | Errors: 0 | Warnings: 1 | Info: 0');
  });

  it('DMN: should have warnings about dmn diagram: the decision table has a default id', function () {
    expect(resultContext.stdout).to.contain('has a default id');
  });
}

// Check that the progress log lines name the linters that ran, and only those
function performLinterLogChecks(resultContext, expectedTypes) {
  ['BPMN', 'DMN'].forEach((linterType) => {
    const expected = expectedTypes.includes(linterType);
    it(`should ${expected ? '' : 'not '}log the ${linterType} linter steps`, function () {
      const logLines = [`Installing the ${linterType} lint runner dependencies`, `Running the ${linterType} linter`];
      logLines.forEach((logLine) => {
        if (expected) {
          expect(resultContext.stdout).to.contain(logLine);
        } else {
          expect(resultContext.stdout).to.not.contain(logLine);
        }
      });
    });
  });
}

describe('Integration Tests', function () {
  // *****************************************************************
  // SBOM
  // *****************************************************************
  performContainerTest('SBOM', { timeout: 30000, hasOutput: true }, 'sbom', null, (resultContext) => {
    it('Output should be valid JSON', function () {
      expect(() => JSON.parse(resultContext.stdout)).to.not.throw();
    });

    it('Should contain a valid BOM format', function () {
      const sbom = JSON.parse(resultContext.stdout);
      // Using Chai's flexible checking
      expect(sbom).to.satisfy((sbomObject) => {
        return sbomObject.bomFormat === 'CycloneDX' || sbomObject.spdxVersion;
      }, 'Must be CycloneDX or SPDX');
    });

    it('Should have a components array', function () {
      const sbom = JSON.parse(resultContext.stdout);
      // Handle potential difference in property names
      const list = sbom.components || sbom.packages;
      expect(list).to.be.an('array').that.is.not.empty;
    });
  });

  // *****************************************************************
  // Help
  // *****************************************************************
  performContainerTest('HELP', { timeout: 5000, hasOutput: true }, 'help', null, (resultContext) => {
    it('should display the usage guide', function () {
      expect(resultContext.stdout).to.include('Usage:');
      expect(resultContext.stdout).to.include('Available Commands:');
    });
  });

  // *****************************************************************
  // bpmnlint
  // *****************************************************************
  performContainerTest('bpmnlint', { timeout: 30000, hasOutput: true }, 'bpmnlint', [`--mount type=bind,src=${__dirname},dst=/project`], (resultContext) => {
    it('should run without errors', function () {
      expect(resultContext.error).to.be.null;
    });

    performLinterLogChecks(resultContext, ['BPMN']);

    performBpmnChecks(resultContext);
  });

  // *****************************************************************
  // bpmnlint + custom rules
  // *****************************************************************
  performContainerTest(
    'bpmnlint with custom rules',
    { timeout: 30000, hasOutput: true },
    'bpmnlint',
    [`--mount type=bind,src=${__dirname},dst=/project`, `-e BPMN_RULES_PATH=/project/bpmn-rules`],
    (resultContext) => {
      it('should run without errors', function () {
        expect(resultContext.error).to.be.null;
      });

      performBpmnChecksWithCustomRule(resultContext);
    }
  );

  // *****************************************************************
  // dmnlint
  // *****************************************************************
  performContainerTest('dmnlint', { timeout: 30000, hasOutput: true }, 'dmnlint', [`--mount type=bind,src=${__dirname},dst=/project`], (resultContext) => {
    it('should run without errors', function () {
      expect(resultContext.error).to.be.null;
    });

    performLinterLogChecks(resultContext, ['DMN']);

    performDmnChecks(resultContext);
  });

  // *****************************************************************
  // dmnlint + custom rules
  // *****************************************************************
  performContainerTest(
    'dmnlint with custom rules',
    { timeout: 30000, hasOutput: true },
    'dmnlint',
    [`--mount type=bind,src=${__dirname},dst=/project`, `-e DMN_RULES_PATH=/project/dmn-rules`],
    (resultContext) => {
      it('should run without errors', function () {
        expect(resultContext.error).to.be.null;
      });

      performDmnChecksWithCustomRule(resultContext);
    }
  );

  // *****************************************************************
  // lint
  // *****************************************************************
  performContainerTest('lint', { timeout: 30000, hasOutput: true }, 'lint', [`--mount type=bind,src=${__dirname},dst=/project`], (resultContext) => {
    it('should run without errors', function () {
      expect(resultContext.error).to.be.null;
    });

    performLinterLogChecks(resultContext, ['BPMN', 'DMN']);

    //BPMN
    performBpmnChecks(resultContext);

    //DMN
    performDmnChecks(resultContext);
  });

  // *****************************************************************
  // lint + bpmn custom rules
  // *****************************************************************
  performContainerTest(
    'lint with custom bpmn rules',
    { timeout: 30000, hasOutput: true },
    'lint',
    [`--mount type=bind,src=${__dirname},dst=/project`, `-e BPMN_RULES_PATH=/project/bpmn-rules`],
    (resultContext) => {
      it('should run without errors', function () {
        expect(resultContext.error).to.be.null;
      });

      //BPMN
      performBpmnChecksWithCustomRule(resultContext);

      //DMN
      performDmnChecks(resultContext);
    }
  );

  // *****************************************************************
  // lint + dmn custom rules
  // *****************************************************************
  performContainerTest(
    'lint with custom dmn rules',
    { timeout: 30000, hasOutput: true },
    'lint',
    [`--mount type=bind,src=${__dirname},dst=/project`, `-e DMN_RULES_PATH=/project/dmn-rules`],
    (resultContext) => {
      it('should run without errors', function () {
        expect(resultContext.error).to.be.null;
      });

      //BPMN
      performBpmnChecks(resultContext);

      //DMN
      performDmnChecksWithCustomRule(resultContext);
    }
  );

  // *****************************************************************
  // lint + bpmn custom rules + dmn custom rules
  // *****************************************************************
  performContainerTest(
    'lint with custom bpmn and dmn rules',
    { timeout: 30000, hasOutput: true },
    'lint',
    [`--mount type=bind,src=${__dirname},dst=/project`, `-e BPMN_RULES_PATH=/project/bpmn-rules`, `-e DMN_RULES_PATH=/project/dmn-rules`],
    (resultContext) => {
      it('should run without errors', function () {
        expect(resultContext.error).to.be.null;
      });

      //BPMN
      performBpmnChecksWithCustomRule(resultContext);

      //DMN
      performDmnChecksWithCustomRule(resultContext);
    }
  );

  // *****************************************************************
  // bpmnlint on a valid Camunda 8.8 model with Zeebe extension elements
  // (the Zeebe moddle descriptor must be loaded, or camunda-compat reports
  // the extensions as missing; the rc deliberately leaves moddleExtensions out)
  // *****************************************************************
  performContainerTest(
    'bpmnlint with Zeebe extension elements',
    { timeout: 30000, hasOutput: true },
    'bpmnlint',
    [`--network none`, `--mount type=bind,src=${__dirname}/../zeebe-extensions,dst=/project`, `-e BPMN_REPORT_FILEPATH=/tmp/bpmn-lint-report`],
    (resultContext) => {
      it('should run without errors', function () {
        expect(resultContext.error).to.be.null;
      });

      it('BPMN: should have lint results with 1 file, no errors, 2 warnings and no info', function () {
        expect(resultContext.stdout).to.contain('LINT RESULTS | Files: 1 | Errors: 0 | Warnings: 2 | Info: 0');
      });

      it('BPMN: should not report Zeebe extension elements that are present', function () {
        expect(resultContext.stdout).to.not.contain('camunda-compat/called-element');
        expect(resultContext.stdout).to.not.contain('camunda-compat/user-task-definition');
        expect(resultContext.stdout).to.not.contain('camunda-compat/zeebe-user-task');
      });

      it('BPMN: should report the invalid variable name from both camunda-compat and the BP3 rules', function () {
        expect(resultContext.stdout).to.contain('(camunda-compat/variable-name)');
        expect(resultContext.stdout).to.contain('(@BP3/bpmn-rules/variable-name-with-invalid-character)');
      });

      it('BPMN: should not report a missing version tag or a job worker user task', function () {
        expect(resultContext.stdout).to.not.contain('version-tag-not-set');
        expect(resultContext.stdout).to.not.contain('no-job-worker-user-task-implementation-type');
      });
    }
  );

  // *****************************************************************
  // lint two BPMN and two DMN models that share element ids
  // (each file needs its own linter, or stateful rules such as
  // no-duplicate-sequence-flows report the second file's flows as duplicates)
  // *****************************************************************
  performContainerTest(
    'lint models that share element ids',
    { timeout: 30000, hasOutput: true },
    'lint',
    [`--network none`, `--mount type=bind,src=${__dirname}/../shared-ids,dst=/project,readonly`, `-e BPMN_REPORT_FILEPATH=/tmp/bpmn-lint-report`, `-e DMN_REPORT_FILEPATH=/tmp/dmn-lint-report`],
    (resultContext) => {
      it('should run without errors', function () {
        expect(resultContext.error).to.be.null;
      });

      it('should lint 2 files of each type with no findings', function () {
        const results = resultContext.stdout.match(/LINT RESULTS \| .*/g);
        expect(results).to.deep.equal(['LINT RESULTS | Files: 2 | Errors: 0 | Warnings: 0 | Info: 0', 'LINT RESULTS | Files: 2 | Errors: 0 | Warnings: 0 | Info: 0']);
      });

      it('should not report duplicates across files', function () {
        expect(resultContext.stdout).to.not.contain('no-duplicate-sequence-flows');
        expect(resultContext.stdout).to.not.contain('no-duplicate-requirements');
      });
    }
  );

  // *****************************************************************
  // bpmnlint on a model that bpmn-moddle reports an import warning for
  // (the warning is reported and the model is still linted)
  // *****************************************************************
  performContainerTest(
    'bpmnlint on a model with an import warning',
    { timeout: 30000, hasOutput: true },
    'bpmnlint',
    [`--network none`, `--mount type=bind,src=${__dirname}/../import-warnings,dst=/project,readonly`, `-e BPMN_REPORT_FILEPATH=/tmp/bpmn-lint-report`],
    (resultContext) => {
      it('should run without errors', function () {
        expect(resultContext.error).to.be.null;
      });

      it('should report the import warning as info', function () {
        expect(resultContext.stdout).to.contain('LINT RESULTS | Files: 1 | Errors: 0 | Warnings: 0 | Info: 1');
        expect(resultContext.stdout).to.contain('Flow: unresolved reference <Missing> (bpmn-moddle)');
      });

      it('should still lint the model', function () {
        expect(resultContext.stdout).to.not.contain('linter-internal');
        expect(resultContext.stdout).to.contain('Linting completed successfully.');
      });
    }
  );

  // *****************************************************************
  // bpmnlint with a custom rule that has its own package.json
  // (camunda-lint installs its dependencies from npm at lint time, so this needs network access)
  // *****************************************************************
  performContainerTest(
    'bpmnlint with a custom rule that has dependencies',
    { timeout: 120000, hasOutput: true },
    'bpmnlint',
    [
      `--mount type=bind,src=${__dirname}/models,dst=/project,readonly`,
      `--mount type=bind,src=${__dirname}/../custom-rule-deps,dst=/rules,readonly`,
      `-e BPMN_RULES_PATH=/rules`,
      `-e BPMN_REPORT_FILEPATH=/tmp/bpmn-lint-report`,
    ],
    (resultContext) => {
      it('should run without errors', function () {
        expect(resultContext.error).to.be.null;
      });

      it('should install the dependency and run the custom rule', function () {
        expect(resultContext.stdout).to.contain('Loaded is-number from the custom rule dependencies: isNumber(7) is true');
        expect(resultContext.stdout).to.contain('(bp3-dynamic-rules/uses-a-dependency)');
      });
    }
  );

  // *****************************************************************
  // bpmnlint with a custom rule that crashes
  // (a rule-error is counted as a warning, so it is reported but doesn't fail the run)
  // *****************************************************************
  performContainerTest(
    'bpmnlint with a rule that crashes',
    { timeout: 30000, hasOutput: true },
    'bpmnlint',
    [
      `--network none`,
      `--mount type=bind,src=${__dirname}/models,dst=/project,readonly`,
      `--mount type=bind,src=${__dirname}/../rule-error,dst=/rules,readonly`,
      `-e BPMN_RULES_PATH=/rules`,
      `-e BPMN_REPORT_FILEPATH=/tmp/bpmn-lint-report`,
    ],
    (resultContext) => {
      it('should run without errors', function () {
        expect(resultContext.error).to.be.null;
      });

      it('should count the crash as a warning', function () {
        expect(resultContext.stdout).to.contain('LINT RESULTS | Files: 1 | Errors: 0 | Warnings: 1 | Info: 2');
      });

      it('should label the crash as a rule error and name the rule', function () {
        expect(resultContext.stdout).to.match(/Rule error integrationTestProcess\.bpmn › .*This rule crashes on purpose \(bp3-dynamic-rules\/crashes-on-process\)/);
      });
    }
  );

  // *****************************************************************
  // bpmnlint without network access + plugins bundled in the image
  // (no npm install should run, so this must not wait on the registry)
  // *****************************************************************
  performContainerTest(
    'bpmnlint offline with bundled plugins',
    { timeout: 30000, hasOutput: true },
    'bpmnlint',
    [
      `--network none`,
      `--mount type=bind,src=${__dirname}/plugins/bundled,dst=/project`,
      `--mount type=bind,src=${__dirname}/models,dst=/project/models,readonly`,
      `-e BPMN_REPORT_FILEPATH=/tmp/bpmn-lint-report`,
    ],
    (resultContext) => {
      it('should run without errors', function () {
        expect(resultContext.error).to.be.null;
      });

      it('should find all the plugins already installed', function () {
        expect(resultContext.stdout).to.contain('[ bpmnlint-plugin-camunda-compat, @BP3/bpmnlint-plugin-bpmn-rules, bpmnlint-plugin-bp3-dynamic-rules ]');
        expect(resultContext.stdout).to.contain('All plugins are already installed.');
        expect(resultContext.stdout).to.not.contain('Installing plugins:');
      });

      it('BPMN: should have lint results with 1 file and no errors', function () {
        expect(resultContext.stdout).to.contain('LINT RESULTS | Files: 1 | Errors: 0 |');
      });
    }
  );

  // *****************************************************************
  // bpmnlint without network access + a plugin that isn't bundled
  // (the installation fails, so the run must stop with a clear error)
  // *****************************************************************
  performContainerTest(
    'bpmnlint offline with a missing plugin',
    { timeout: 60000, hasOutput: true, expectFailure: true },
    'bpmnlint',
    [
      `--network none`,
      `--mount type=bind,src=${__dirname}/plugins/missing,dst=/project`,
      `--mount type=bind,src=${__dirname}/models,dst=/project/models,readonly`,
      `-e BPMN_REPORT_FILEPATH=/tmp/bpmn-lint-report`,
      `-e npm_config_fetch_retries=0`,
    ],
    (resultContext) => {
      it('should exit with an error', function () {
        expect(resultContext.status).to.not.equal(0);
      });

      it('should name the plugin that could not be installed', function () {
        expect(resultContext.stdout).to.contain('Installing plugins: [ bpmnlint-plugin-does-not-exist ]');
        expect(resultContext.stderr).to.contain('Could not install: [ bpmnlint-plugin-does-not-exist ]');
        expect(resultContext.stderr).to.contain('npm error');
      });

      it('should not run the linter', function () {
        expect(resultContext.stdout).to.not.contain('LINT RESULTS');
      });
    }
  );
});
