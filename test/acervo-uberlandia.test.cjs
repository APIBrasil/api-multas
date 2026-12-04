const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const test = require('node:test');

test('leitura e atualização local dos editais históricos de Uberlândia', () => {
    const python = process.env.MG_ACERVO_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const resultado = spawnSync(python, ['-B', '-m', 'unittest', 'discover', '-s', 'test', '-p', '*_test.py'], {
        cwd: join(__dirname, '..'), encoding: 'utf8', windowsHide: true, timeout: 30000,
    });
    assert.ifError(resultado.error);
    assert.equal(resultado.status, 0, resultado.stderr);
    assert.match(resultado.stderr, /Ran [1-9]\d* tests? in/);
});
