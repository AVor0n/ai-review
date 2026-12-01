import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// Модуль моделей тянет пути данных из HOME: подменяем его до импорта
process.env.HOME = mkdtempSync(join(tmpdir(), 'pr-reviewer-test-'));
const { processOutput } = await import('../src/agents.mjs');

test('ошибка CLI с HTML-страницей сервера: статус из начала виден, разметки и стилей нет (BUG-034)', () => {
    const page = `<html><head><style>${'.tower{transform:translateZ(300px)}'.repeat(300)}</style></head><body><h1>Access denied</h1>${'<p>details</p>'.repeat(300)}</body></html>`;
    const text = processOutput(`Error: unexpected status 403 Forbidden: ${page}`);
    assert.ok(text.startsWith('Error: unexpected status 403 Forbidden: Access denied'));
    assert.ok(!text.includes('translateZ') && !text.includes('<'));
    assert.ok(text.length <= 803);
});

test('короткая ошибка — целиком, длинная — начало и конец', () => {
    assert.equal(processOutput('  model not found\n'), 'model not found');
    const long = `start ${'x'.repeat(2000)} final line`;
    const text = processOutput(long);
    assert.ok(text.startsWith('start ') && text.endsWith('final line') && text.includes(' … '));
});
