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

const yargs = require('yargs/yargs');
const { hideBin } = require('yargs/helpers');
const tinyglob = require('tiny-glob');
const fs = require('fs');
const path = require('path');
const junitReportBuilder = require('junit-report-builder');
const { execSync } = require('child_process');
const { styleText } = require('util');
const { logger } = require('./logger');

const { Linter: BpmnLinter } = require('bpmnlint');
const BpmnNodeResolver = require('bpmnlint/lib/resolver/node-resolver');
const { BpmnModdle } = require('bpmn-moddle');
const { Linter: DmnLinter } = require('dmnlint');
const DmnNodeResolver = require(path.join(path.dirname(require.resolve('dmnlint')), 'resolver', 'node-resolver.js'));
const { DmnModdle } = require('dmn-moddle');

// --- Define and parse command-line arguments using yargs ---
const argv = yargs(hideBin(process.argv))
  .usage('Usage: $0 <pattern> [options]')
  .command('$0 <pattern>', 'Lint files (BPMN/DMN) matching the pattern', (yargs) => {
    yargs.positional('pattern', {
      describe: 'Pattern to match files (e.g., "/diagrams/*.bpmn" or "/diagrams/*.dmn")',
      type: 'string',
    });
  })
  .option('type', {
    alias: 't',
    describe: 'Type of linter to use',
    choices: ['bpmn', 'dmn'],
    demandOption: true,
  })
  .option('config', {
    alias: 'c',
    describe: 'Path to the lintrc configuration file.\r\n(ex.: /project/config/.bpmnlintrc or /project/config/.dmnlintrc)',
    type: 'string',
  })
  .option('output', {
    alias: 'o',
    describe: 'Path for the output report file. The file extension will be added automatically.\r\n(ex.: /project/output/myReport)',
    type: 'string',
    default: 'lint-report',
  })
  .option('format', {
    alias: 'f',
    describe: 'Format for the report',
    choices: ['json', 'html', 'junit'],
    default: 'json',
  })
  .option('custom-rules-path', {
    alias: 'r',
    describe: 'Path to a directory containing custom rule files.\r\n(ex.: /project/my-custom-rules)',
    type: 'string',
  })
  .option('custom-rules-severity', {
    alias: 's',
    describe: 'Severity for the dynamically loaded custom rules.',
    choices: ['off', 'warn', 'error'],
    default: 'warn',
  })
  .option('install-custom-deps', {
    alias: 'i',
    type: 'boolean',
    default: false,
    describe: 'If a custom rules directory has a package.json, automatically run "npm install". Use with caution in untrusted environments.',
  })
  .option('show-console-table', {
    alias: 'table',
    type: 'boolean',
    description: 'Show results table on the console',
    default: true,
  })
  .demandCommand(1, 'You must provide a pattern for the files to lint.')
  .help().argv;

// Map of linter types to their configurations
const LINTER_CONFIGS = {
  bpmn: {
    name: 'bpmnlint',
    getLinter: (finalConfig) =>
      new BpmnLinter({
        config: finalConfig,
        resolver: new BpmnNodeResolver(),
      }),
    getModdle: (finalConfig) => new BpmnModdle(loadModdleExtensions(finalConfig.moddleExtensions)),
    getModdleName: () => 'bpmn-moddle',
    reportTitle: 'BPMN Lint Report',
    defaultConfig: {
      extends: ['bpmnlint:recommended', 'plugin:bp3-dynamic-rules/all'],
      rules: {
        'label-required': 'warn',
        // 'camunda-compat/implementation': 'warn',
        'camunda-compat/subscription': 'warn',
      },
      // Web Modeler projects are Camunda 8, so always parse with the Zeebe descriptor (an rc file can
      // still override it). Without it, Zeebe extension elements are untyped and camunda-compat reports
      // them as missing.
      moddleExtensions: {
        zeebe: 'zeebe-bpmn-moddle/resources/zeebe.json',
      },
    },
    // prettier-ignore
    defaultDependencies: {
      "bpmnlint": "*",
      "bpmnlint-utils": "*"
    },
  },
  dmn: {
    name: 'dmnlint',
    getLinter: (finalConfig) =>
      new DmnLinter({
        config: finalConfig,
        resolver: new DmnNodeResolver(),
      }),
    getModdle: (finalConfig) => new DmnModdle(loadModdleExtensions(finalConfig.moddleExtensions)),
    getModdleName: () => 'dmn-moddle',
    reportTitle: 'DMN Lint Report',
    defaultConfig: {
      extends: ['dmnlint:recommended', 'plugin:bp3-dynamic-rules/all'],
      rules: {},
    },
    // prettier-ignore
    defaultDependencies: {
      "dmnlint": "*",
      "dmnlint-utils": "*",
    },
  },
};

// --- Helper functions ---
function exitWithError(message) {
  logger.error(message);
  process.exit(1);
}

// --- Prepare the dynamic plugin by copying custom rules and installing their dependencies ---
function prepareDynamicPlugin(customRulesPath, installDeps, linterType) {
  if (!customRulesPath) {
    logger.debug('Custom rules path not provided. Skipping dynamic plugin generation.');
    return;
  }

  const pluginPath = path.join(__dirname, 'bp3-dynamic-rules');
  const pluginRulesPath = path.join(pluginPath, 'rules');
  const pluginPackageJsonPath = path.join(pluginPath, 'package.json');
  const sourceRulesPath = path.resolve(process.cwd(), customRulesPath);
  const sourcePackageJsonPath = path.join(sourceRulesPath, 'package.json');

  const linterConfig = LINTER_CONFIGS[linterType];
  let finalDeps = JSON.parse(JSON.stringify(linterConfig.defaultDependencies));

  // Remove older/existing artifacts
  cleanupDynamicPlugin(false, linterType);

  // Move any dependencies from the rules source to the plugin
  const pluginPackageJson = JSON.parse(fs.readFileSync(pluginPackageJsonPath, 'utf-8'));
  if (fs.existsSync(sourcePackageJsonPath)) {
    const sourcePackageJson = JSON.parse(fs.readFileSync(sourcePackageJsonPath, 'utf-8'));
    finalDeps = sourcePackageJson.dependencies || finalDeps;
  }
  pluginPackageJson.dependencies = finalDeps;
  fs.writeFileSync(pluginPackageJsonPath, JSON.stringify(pluginPackageJson, null, 2));

  // Copy rule files from source to the plugin
  logger.debug(`Copying rules from ${sourceRulesPath} to ${pluginRulesPath}`);
  const sourceAllFiles = fs.readdirSync(sourceRulesPath, { recursive: true });
  const sourceRuleFiles = sourceAllFiles.filter((file) => file.endsWith('.js') && !file.split(path.sep).includes('node_modules') && !file.split(path.sep).includes('.git'));

  sourceRuleFiles.forEach((file) => {
    const sourceFile = path.join(sourceRulesPath, file);
    const destFile = path.join(pluginRulesPath, file);
    fs.mkdirSync(path.dirname(destFile), { recursive: true });
    fs.copyFileSync(sourceFile, destFile);
  });
  logger.debug(`Copied ${sourceRuleFiles.length} rule file(s).`);

  // Install dependencies if needed
  if (Object.keys(finalDeps).length > 0) {
    if (installDeps) {
      logger.info('Installing dependencies for dynamic plugin...');
      try {
        execSync('npm install', { cwd: pluginPath, stdio: 'pipe' });
        logger.info('Dependencies installed successfully.');
      } catch (error) {
        throw new Error(`Failed to run 'npm install' in dynamic rules plugin directory: ${error.stderr.toString()}`);
      }
    } else {
      throw new Error(`Custom rules require dependencies, but they are not installed. ` + `Please use the '-i' or '--install-custom-deps' flag.`);
    }
  }
}

// --- Cleans up the artifacts created by prepareDynamicPlugin ---
function cleanupDynamicPlugin(doResetPackageJson = false, linterType = 'bpmn') {
  logger.debug('Cleaning up dynamic plugin environment...');
  const pluginPath = path.join(__dirname, 'bp3-dynamic-rules');
  const pluginRulesPath = path.join(pluginPath, 'rules');
  const pluginNodeModulesPath = path.join(pluginPath, 'node_modules');

  if (fs.existsSync(pluginRulesPath)) {
    fs.rmSync(pluginRulesPath, { recursive: true, force: true });
  }
  if (fs.existsSync(pluginNodeModulesPath)) {
    fs.rmSync(pluginNodeModulesPath, { recursive: true, force: true });
  }
  fs.mkdirSync(pluginRulesPath);

  if (doResetPackageJson) {
    // Restore original package.json
    const pluginPackageJsonPath = path.join(pluginPath, 'package.json');
    const pluginPackageJson = JSON.parse(fs.readFileSync(pluginPackageJsonPath, 'utf-8'));
    const linterConfig = LINTER_CONFIGS[linterType];
    pluginPackageJson.dependencies = linterConfig.defaultDependencies;
    fs.writeFileSync(pluginPackageJsonPath, JSON.stringify(pluginPackageJson, null, 2));
  }
}

// Load the moddle extensions named in the config, as upstream bpmnlint does. A string value is a module
// or file to require: package names resolve from the runner's own install (where zeebe-bpmn-moddle is),
// and lint.js has already made relative paths absolute. A null value turns an extension off.
function loadModdleExtensions(moddleExtensions) {
  const extensions = {};
  for (const [prefix, extension] of Object.entries(moddleExtensions || {})) {
    if (extension == null) {
      continue;
    }
    if (typeof extension !== 'string') {
      extensions[prefix] = extension;
      continue;
    }
    try {
      extensions[prefix] = require(require.resolve(extension, { paths: [process.cwd(), __dirname] }));
    } catch (err) {
      throw new Error(`Could not load moddle extension <${prefix}> from ${extension}: ${err.message}`);
    }
    logger.debug(`Loaded moddle extension <${prefix}> from ${extension}`);
  }
  return extensions;
}

async function findFiles(pattern) {
  logger.debug(`Searching for files matching: "${pattern}"`);
  const normalizedPattern = pattern.replace(/\\/gm, '/');
  const files = await tinyglob(normalizedPattern, { absolute: true, filesOnly: true, dot: true });

  if (files.length === 0) {
    logger.warn(`No files found matching the pattern: "${pattern}"`);
  } else {
    logger.debug(`Found ${files.length} files to lint.`);
  }
  return files;
}

// Every finding is exactly one of error, warning or info, and is counted and labelled as that everywhere.
// - A rule that crashed (lint-core's 'rule-error') is a warning: it should be seen, but a broken rule, often
//   in a plugin the user can't change, shouldn't fail their pipeline.
// - A file that couldn't be linted at all ('internal-error') is an error.
// - A moddle import warning ('import-warning') is info: the file is still linted.
function severityOf(issue) {
  const category = issue.category?.toLowerCase() || 'info';
  if (category === 'rule-error') return 'warning';
  if (category.includes('error')) return 'error';
  if (category.startsWith('warn')) return 'warning';
  return 'info';
}

function countBySeverity(issues) {
  const counts = { totalErrors: 0, totalWarnings: 0, totalInfo: 0 };
  for (const issue of issues) {
    const severity = severityOf(issue);
    if (severity === 'error') counts.totalErrors++;
    else if (severity === 'warning') counts.totalWarnings++;
    else counts.totalInfo++;
  }
  return counts;
}

async function lintFiles(files, createLinter, moddle, linterType) {
  const allIssues = [];

  const linterConfig = LINTER_CONFIGS[linterType];
  const moddleName = linterConfig.getModdleName();

  for (const file of files) {
    const fileName = path.basename(file);
    try {
      logger.debug(`- Parsing diagram: ${fileName}`);
      const xmlContent = fs.readFileSync(file, 'utf-8');

      const { rootElement, warnings: parseWarnings } = await moddle.fromXML(xmlContent);

      if (parseWarnings && parseWarnings.length) {
        parseWarnings.forEach((warning) => {
          logger.debug(`    - [import-warning] (${moddleName}) ${warning.element ? warning.element.id : 'FileLevel'}: ${warning.message}`);
          allIssues.push({
            file: fileName,
            id: warning.element?.id || 'FileLevel',
            message: warning.message,
            category: 'import-warning',
            rule: moddleName,
          });
        });
      }

      logger.info(` - Linting diagram: ${fileName}...`);
      // A new linter for each file, as bpmnlint's own CLI does: the linter caches its rule instances,
      // and some rules (e.g. no-duplicate-sequence-flows) keep state in them, which would otherwise
      // leak into the files linted after it
      const linter = createLinter();
      const report = await linter.lint(rootElement);
      if (Object.keys(report).length === 0) {
        logger.debug('  No issues found.');
      }

      Object.entries(report).forEach(([ruleName, issues]) => {
        issues.forEach((issue) => {
          logger.debug(`- [${issue.category}] (${ruleName}) ${issue.id || 'N/A'}: ${issue.message}`);
          allIssues.push({ file: fileName, rule: ruleName, ...issue });
        });
      });
    } catch (lintError) {
      logger.error(`A critical error occurred while processing [${fileName}]:`, lintError.message);
      allIssues.push({
        file: fileName,
        id: 'Fatal',
        message: lintError.message,
        category: 'internal-error',
        rule: 'linter-internal',
      });
    }
  }

  return { allIssues, ...countBySeverity(allIssues) };
}

function generateReport({ allIssues, totalErrors, totalWarnings, totalInfo }, lintedFiles, format, outputPath, showConsoleTable, linterType) {
  let reportDetails = '';

  const theme = {
    error: styleText('red', ' ❌ Error'),
    warning: styleText('yellow', ' ⚠️ Warning'),
    ruleError: styleText('yellow', ' ⚠️ Rule error'),
    info: styleText('blueBright', ` ℹ️ Info`),
  };

  if (showConsoleTable && allIssues.length > 0) {
    allIssues.forEach((issue) => {
      const severity = severityOf(issue);
      const isError = severity === 'error';
      const label = issue.category === 'rule-error' ? theme.ruleError : theme[severity];
      const file = path.basename(issue.file);
      const output = isError ? totalErrors > 0 : totalErrors === 0;
      if (output) {
        reportDetails += `${label} ${styleText('cyan', file)} › ${issue.id || 'N/A'}: ${issue.message} ${styleText('gray', `(${issue.rule})`)}\n`;
      }
    });
  } else {
    reportDetails = '\n No issues found!\n';
  }

  // Footer Summary
  logger.info(`
${styleText('gray', '-'.repeat(60))}
${styleText('bold', 'LINT RESULTS')} | Files: ${lintedFiles.length} | Errors: ${styleText(['red', 'bold'], String(totalErrors))} | Warnings: ${styleText(['yellow', 'bold'], String(totalWarnings))} | Info: ${styleText(['blueBright', 'bold'], String(totalInfo))}`);

  const extension = format === 'junit' ? 'xml' : format;
  const finalOutputPath = path.resolve(
    process.cwd(),
    `${outputPath}${outputPath.toLowerCase().indexOf(linterType) < 0 ? `-${linterType}` : ``}${outputPath.indexOf(extension) < 0 ? `.${extension}` : ``}`
  );
  let reportContent;

  try {
    // Ensure the output directory exists
    const outputDir = path.dirname(finalOutputPath);
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    const linterConfig = LINTER_CONFIGS[linterType];
    const reportTitle = linterConfig.reportTitle;

    switch (format) {
      case 'json':
        reportContent = JSON.stringify(
          {
            summary: { totalFiles: lintedFiles.length, totalIssues: allIssues.length, totalErrors, totalWarnings, totalInfo },
            issues: allIssues,
          },
          null,
          2
        );
        fs.writeFileSync(finalOutputPath, reportContent);
        break;

      case 'html':
        reportContent = `
          <html>
            <head>
              <title>${reportTitle}</title>
              <style>
                body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; margin: 2em; background-color: #f9f9f9; color: #333; }
                h1, h2 { color: #111; border-bottom: 1px solid #ddd; padding-bottom: 10px; }
                .summary { background-color: #fff; padding: 1em 1.5em; border-radius: 8px; margin-bottom: 2em; border: 1px solid #ddd; }
                table { width: 100%; border-collapse: collapse; background-color: #fff; border-radius: 8px; overflow: hidden; border: 1px solid #ddd; }
                th, td { padding: 12px 15px; text-align: left; border-bottom: 1px solid #eee; }
                th { background-color: #f2f2f2; font-weight: 600; }
                tbody tr:nth-child(even) { background-color: #f9f9f9; }
                tbody tr:hover { background-color: #f1f1f1; }
                .icon { width: 16px; height: 16px; margin-right: 6px; vertical-align: text-bottom; fill: currentColor; }
                .severity-badge { display: inline-flex; align-items: center; padding: 4px 10px; border-radius: 12px; font-size: 0.85em; font-weight: 600; line-height: 1; border: 1px solid transparent; }
                .severity-warning { background-color: #fff7ed; color: #c2410c; border-color: #fdba74; }
                .severity-error { background-color: #fef2f2; color: #b91c1c; border-color: #fca5a5; }
                .severity-info { background-color: #eff6ff; color: #1e40af; border-color: #93c5fd; }
                .file-path { font-family: monospace; font-size: 0.9em; color: #555; }
              </style>
            </head>
            <body>
              <h1>${reportTitle}</h1>
              <div class="summary">
                <h2>Summary</h2>
                <p><strong>Total Files Linted:</strong> ${lintedFiles.length}</p>
                <p><strong>Total Issues:</strong> ${allIssues.length}</p>
                <p><strong>Total Errors:</strong> ${totalErrors}</p>
                <p><strong>Total Warnings:</strong> ${totalWarnings}</p>
                <p><strong>Total Info:</strong> ${totalInfo}</p>
              </div>
              <h2>All Issues (${allIssues.length})</h2>
              ${
                allIssues.length > 0
                  ? `
                <table>
                  <thead>
                    <tr>
                      <th>Severity</th>
                      <th>File</th>
                      <th>Element ID</th>
                      <th>Rule</th>
                      <th>Message</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${allIssues
                      .map((issue) => {
                        const level = severityOf(issue);
                        let severity;
                        let icon = '';
                        let severityClass = '';
                        if (level === 'error') {
                          // DEPRECATED: '<span class="icon">❌</span>';
                          icon = `<svg class="icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm5 13.59L15.59 17 12 13.41 8.41 17 7 15.59 10.59 12 7 8.41 8.41 7 12 10.59 15.59 7 17 8.41 13.41 12 17 15.59z"/></svg>`;
                          severityClass = 'severity-error';
                          severity = 'Error';
                        } else if (level === 'warning') {
                          // DEPRECATED: icon = '<span class="icon">⚠️</span>';
                          icon = `<svg class="icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 2L1 21h22L12 2zm1 14h-2v2h2v-2zm0-6h-2v4h2v-4z"/></svg>`;
                          severityClass = 'severity-warning';
                          severity = issue.category === 'rule-error' ? 'Rule error' : 'Warning';
                        } else {
                          icon = `<svg class="icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>`;
                          severityClass = 'severity-info';
                          severity = 'Info';
                        }
                        return `
                            <tr>
                              <td class="${severityClass}">${icon}${severity}</td>
                              <td class="file-path">${issue.file}</td>
                              <td>${issue.id || 'N/A'}</td>
                              <td>${issue.rule}</td>
                              <td>${issue.message}</td>
                            </tr>
                          `;
                      })
                      .join('')}
                  </tbody>
                </table>
              `
                  : '<p>No issues found.</p>'
              }
            </body>
          </html>
        `;
        fs.writeFileSync(finalOutputPath, reportContent);
        break;

      case 'junit':
        const builder = junitReportBuilder.newBuilder();
        const suite = builder.testSuite().name(`${linterType}-lint-report`).time(0);

        lintedFiles.forEach((file) => {
          const issuesForFile = allIssues.filter((issue) => issue.file === file);
          const testCase = suite.testCase().className(file).name(`${linterType.toUpperCase()} Linting`);

          if (issuesForFile.length > 0) {
            const failureMessages = issuesForFile.map((issue) => `[${issue.category}] (${issue.rule}) ${issue.id || 'N/A'}: ${issue.message}`).join('\n');
            testCase.failure(failureMessages);
          }
        });

        builder.writeTo(finalOutputPath);
        break;
    }

    logger.info(`${format.toUpperCase()} report saved to: ${finalOutputPath}`);
  } catch (error) {
    exitWithError(`Error writing report to ${finalOutputPath}: ${error.message}`);
  }
  return reportDetails;
}

// --- Main Execution Logic ---
async function main() {
  const linterType = argv.type;
  const configDefault = linterType === 'bpmn' ? '.bpmnlintrc' : '.dmnlintrc';
  const configPath = argv.config || configDefault;
  const { pattern, output: outputPath, format, customRulesPath, customRulesSeverity, installCustomDeps, showConsoleTable } = argv;

  logger.debug(
    `Lint runner arguments parsed: 
${JSON.stringify(
  {
    type: linterType,
    files: pattern,
    config: configPath,
    output: outputPath,
    format: format,
    customRulesPath: customRulesPath,
    customRulesSeverity: customRulesSeverity,
    installCustomDeps: installCustomDeps,
    showConsoleTable: showConsoleTable,
  },
  null,
  2
)}`
  );

  let dynamicPluginWasPrepared = false;

  try {
    // Validate linter type
    if (!Object.keys(LINTER_CONFIGS).includes(linterType)) {
      throw new Error(`Invalid linter type: ${linterType}. Must be one of: ${Object.keys(LINTER_CONFIGS).join(', ')}`);
    }

    const linterConfig = LINTER_CONFIGS[linterType];

    // Prepare the dynamic plugin if a path is provided
    if (customRulesPath) {
      prepareDynamicPlugin(customRulesPath, installCustomDeps, linterType);
      dynamicPluginWasPrepared = true;
    }

    // Load Configuration
    let finalConfig = JSON.parse(JSON.stringify(linterConfig.defaultConfig));
    try {
      const configFilePath = path.resolve(process.cwd(), configPath);
      logger.debug(`Loading configuration from: ${configFilePath}`);
      const configFileContent = fs.readFileSync(configFilePath, 'utf-8');
      // Need to merge objects here, not override :: finalConfig = JSON.parse(configFileContent);
      let configFromFile = JSON.parse(configFileContent);
      Object.keys(configFromFile).forEach((key) => {
        let sourceValue = configFromFile[key];
        if (finalConfig[key] != null && sourceValue != null) {
          // extends can be provided as a string, otherwise we're handling either arrays or objects
          if (typeof sourceValue === 'string' && !finalConfig[key].includes(sourceValue)) {
            // extends can be a string
            finalConfig[key].push(sourceValue);
          } else if (Array.isArray(finalConfig[key])) {
            finalConfig[key] = Array.from(new Set([...finalConfig[key], ...sourceValue]));
          } else if (typeof finalConfig[key] === 'object') {
            finalConfig[key] = Object.assign(finalConfig[key], sourceValue);
          }
        } else {
          finalConfig[key] = sourceValue;
        }
      });
    } catch (error) {
      exitWithError(`Could not load or parse the configuration file at "${configPath}": ${error.message}`);
    }

    // Override severities for custom rules if specified
    if (customRulesPath) {
      // make sure that the dynamic plugin is added to the config when loading the linter
      if (finalConfig?.extends?.indexOf('plugin:bp3-dynamic-rules/all') < 0) {
        finalConfig.extends.push('plugin:bp3-dynamic-rules/all');
      }
      // make sure that each rule has a default severity if one was provided
      if (customRulesSeverity) {
        for (const rule in finalConfig.rules) {
          if (rule.startsWith('dynamic-rules/')) {
            finalConfig.rules[rule] = customRulesSeverity;
          }
        }
      }
    }

    // Load the appropriate linter and resolver
    // const Linter = linterConfig.Linter();
    // const NodeResolver = linterConfig.NodeResolver();

    logger.debug(`Initializing Linter for ${linterType} with config=${JSON.stringify(finalConfig, null, 2)}`);
    // const linter = new Linter({
    //   config: finalConfig,
    //   resolver: new NodeResolver(),
    // });
    const createLinter = () => linterConfig.getLinter(finalConfig);
    const moddle = linterConfig.getModdle(finalConfig);

    // Enumerate Files
    logger.debug(`Searching for files using the pattern "${pattern}"`);
    const files = await findFiles(pattern);
    logger.debug(`Files found: [${files.join(', ')}]`);
    if (files.length === 0) {
      logger.warn('No files found to lint.');
      return;
    }

    // Lint Files
    const lintResults = await lintFiles(files, createLinter, moddle, linterType);

    // Generate Report
    const reportList = generateReport(lintResults, files, format, outputPath, showConsoleTable, linterType);

    // Final decision on exit code
    if (lintResults.totalErrors > 0) {
      throw new Error(`Found ${lintResults.totalErrors} error(s):\n${reportList}`);
    } else {
      logger.info(`LINT REPORT:\n${reportList}`);
    }
  } catch (err) {
    exitWithError(err.message);
  } finally {
    // Always clean up if we prepared the plugin
    if (dynamicPluginWasPrepared) {
      cleanupDynamicPlugin(true, linterType);
    }
  }
}

main().catch((err) => {
  exitWithError(`An unexpected top-level error occurred: ${err.message}`);
});
