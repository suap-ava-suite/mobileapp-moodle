const ts = require('typescript');

/**
 * Extracts the ordered literal pairs without evaluating the source.
 */
function readIfrnLanguageEntries(text, fileName = 'ifrn-language.ts') {
    const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const fail = (offset, message) => {
        const { line, character } = source.getLineAndCharacterOfPosition(offset);

        throw new Error(`${fileName}:${line + 1}:${character + 1}: ${message}`);
    };

    const [diagnostic] = source.parseDiagnostics;
    if (diagnostic) {
        fail(diagnostic.start ?? 0, ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    }

    const declarations = source.statements.filter(ts.isVariableStatement)
        .flatMap(statement => [...statement.declarationList.declarations])
        .filter(declaration => ts.isIdentifier(declaration.name) && declaration.name.text === 'IFRN_PT_BR');
    if (declarations.length !== 1) {
        fail(declarations[1]?.getStart(source) ?? 0, 'Expected exactly one top-level IFRN_PT_BR declaration');
    }

    const [declaration] = declarations;
    if (!(declaration.parent.flags & ts.NodeFlags.Const)
        || !declaration.initializer || !ts.isObjectLiteralExpression(declaration.initializer)) {
        fail(declaration.getStart(source), 'IFRN_PT_BR must be a const initialized with an object literal');
    }

    const seen = new Set();
    const entries = [];
    for (const property of declaration.initializer.properties) {
        if (!ts.isPropertyAssignment(property) || !ts.isStringLiteral(property.name) || !ts.isStringLiteral(property.initializer)) {
            fail(property.getStart(source), 'Expected a property with a string literal key and value');
        }

        const key = property.name.text;
        if (key === '__proto__') {
            fail(property.name.getStart(source), 'The __proto__ key has different semantics in JSON and an object literal');
        }
        if (seen.has(key)) {
            fail(property.name.getStart(source), `Duplicate translation key: ${JSON.stringify(key)}`);
        }
        seen.add(key);
        entries.push([key, property.initializer.text]);
    }

    return entries;
}

module.exports = { readIfrnLanguageEntries };
