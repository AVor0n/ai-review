import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// Данные сервиса лежат в HOME: подменяем его до импорта
process.env.HOME = mkdtempSync(join(tmpdir(), 'pr-reviewer-migrate-'));
const { projectNamesPatch } = await import('../src/migrate.mjs');

const repos = (...slugs) => slugs.map((slug) => ({ workspace: 'team', slug, remote: `git@example.com:team/${slug}.git` }));

test('перенос имён проекта: шаблон веток по частому ключу, QA по прошлым тестированиям, общий префикс', () => {
    const patch = projectNamesPatch(
        { repos: repos('acme-frontend', 'acme-backend', 'acme-android'), agents: {} },
        { branches: ['PROJ-1-a', 'feature/proj-2', 'OTHER-3', 'hotfix'], testedRepos: ['acme-frontend', 'acme-frontend'] },
    );
    assert.deepEqual(patch, { branchPattern: 'PROJ-\\d+', qa: { frontend: 'acme-frontend', backend: 'acme-backend' }, displayPrefix: 'acme-' });
});

test('перенос не трогает заданные значения и ничего не выдумывает без данных', () => {
    const config = { repos: repos('acme-frontend', 'acme-backend'), agents: {}, branchPattern: '.', qa: { frontend: 'acme-frontend', backend: 'acme-backend' }, displayPrefix: '' };
    assert.equal(projectNamesPatch(config, { branches: ['PROJ-1'], testedRepos: ['acme-frontend'] }), null);
    assert.equal(projectNamesPatch({ repos: repos('web'), agents: {} }, { branches: ['hotfix'], testedRepos: [] }), null);
    assert.deepEqual(projectNamesPatch({ repos: repos('web', 'api'), agents: {} }, { branches: [], testedRepos: ['web'] }), { qa: { frontend: 'web' } });
});

test('старый образ бэкенда QA — только <qa.backend>-qa, чужие *-backend-qa и новые не трогаются', async () => {
    const { legacyBackendImages } = await import('../src/qa.mjs');
    const images = ['acme-backend-qa:6b688e561599', 'acme-backend-qa:<none>', 'myapp-backend-qa:latest', 'pr-reviewer-qa-backend:abc', 'postgres:16', 'acme-backend:1'];
    assert.deepEqual(legacyBackendImages(images, 'acme-backend'), ['acme-backend-qa:6b688e561599']);
    assert.deepEqual(legacyBackendImages(images, undefined), []);
});

test('новый SSH-хост Bitbucket (#76): меняется только git@bitbucket.org, остальное как было', async () => {
    const { bitbucketSshRemote } = await import('../src/git.mjs');
    assert.equal(bitbucketSshRemote('git@bitbucket.org:team/web.git'), 'git@ssh.bitbucket.org:team/web.git');
    assert.equal(bitbucketSshRemote('ssh://git@bitbucket.org/team/web.git'), 'ssh://git@ssh.bitbucket.org/team/web.git');
    for (const remote of ['git@ssh.bitbucket.org:team/web.git', 'https://bitbucket.org/team/web.git', 'git@github.com:team/web.git', '/home/me/web', undefined]) {
        assert.equal(bitbucketSshRemote(remote), remote);
    }
});

test('перенос на ssh.bitbucket.org: config.json получает новые адреса, без старых — ничего', async () => {
    const { sshHostPatch } = await import('../src/migrate.mjs');
    const config = { repos: [{ workspace: 'team', slug: 'web', remote: 'git@bitbucket.org:team/web.git', source: '/src/web' }, { workspace: 'team', slug: 'api', remote: 'git@ssh.bitbucket.org:team/api.git' }] };
    assert.deepEqual(sshHostPatch(config), {
        repos: [{ workspace: 'team', slug: 'web', remote: 'git@ssh.bitbucket.org:team/web.git', source: '/src/web' }, config.repos[1]],
    });
    assert.equal(sshHostPatch({ repos: [config.repos[1]] }), null);
    assert.equal(sshHostPatch({ repos: [] }), null);
});

test('клон со старым origin получает новый адрес, чужой origin не трогается', async () => {
    const { execFileSync } = await import('node:child_process');
    const { fixOrigin, originOf } = await import('../src/git.mjs');
    const repo = (origin) => {
        const dir = mkdtempSync(join(tmpdir(), 'pr-reviewer-origin-'));
        execFileSync('git', ['init', '--quiet', dir]);
        execFileSync('git', ['remote', 'add', 'origin', origin], { cwd: dir });
        return dir;
    };
    const old = repo('git@bitbucket.org:team/web.git');
    assert.equal(fixOrigin(old), 'git@ssh.bitbucket.org:team/web.git');
    assert.equal(originOf(old), 'git@ssh.bitbucket.org:team/web.git');
    const other = repo('git@github.com:team/web.git');
    fixOrigin(other);
    assert.equal(originOf(other), 'git@github.com:team/web.git');
});
