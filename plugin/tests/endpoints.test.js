import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  enrichEndpoints,
  fallbackName,
  inferModuleFromPath,
  moduleLabelFor,
  parseControllerSource,
  translateName,
} from '../lib/endpoints.js';

const CONTROLLER = [
  'package com.acme.system;',
  'import org.springframework.web.bind.annotation.*;',
  '',
  '/**',
  ' * 用户管理',
  ' */',
  '@RestController',
  '@RequestMapping("/system/user")',
  'public class SysUserController {',
  '',
  '    /** 获取用户列表 */',
  '    @GetMapping("/list")',
  '    public R<List<SysUserVo>> list() { return null; }',
  '',
  '    @PostMapping("/export")',
  '    public void export(HttpServletResponse response) { }',
  '',
  '    /** 用户登录 */',
  '    @SaIgnore',
  '    @PostMapping("/login")',
  '    public String login() { return "ok"; }',
  '',
  '    @GetMapping("/bare") @SaCheckPermission("system:user:query")',
  '    public String bare() { return "ok"; }',
  '}',
].join('\n');

test('parses controller comments into module and endpoint names', () => {
  const parsed = parseControllerSource(CONTROLLER, 'SysUserController.java');
  assert.equal(parsed.module, 'SysUserController');
  assert.equal(parsed.moduleLabel, '用户管理');
  assert.equal(parsed.routes.length, 4);
  const list = parsed.routes.find((route) => route.path === '/system/user/list');
  assert.equal(list.method, 'GET');
  assert.equal(list.name, '获取用户列表');
  assert.equal(list.nameSource, 'comment');
  const exported = parsed.routes.find((route) => route.path === '/system/user/export');
  assert.equal(exported.name, '用户导出');
  assert.equal(exported.nameSource, 'path');
  const login = parsed.routes.find((route) => route.path === '/system/user/login');
  assert.equal(login.publicAccess, true);
  assert.equal(login.name, '用户登录');
  const bare = parsed.routes.find((route) => route.path === '/system/user/bare');
  assert.equal(bare.publicAccess, false);
  assert.equal(bare.name, 'bare');
});

test('translates method names and path segments when no comment exists', () => {
  assert.equal(translateName('smsCode'), '短信验证码');
  assert.equal(translateName('getInfo'), '获取信息');
  assert.equal(fallbackName('list', '/system/user/list'), '用户列表');
  assert.equal(fallbackName('', '/app/auth/smsCode'), '短信验证码');
  assert.equal(moduleLabelFor('OrderController', ''), '订单');
  const inferred = inferModuleFromPath('/app/auth/smsCode');
  assert.equal(inferred.module, 'auth');
  assert.equal(inferred.moduleLabel, '认证');
});

test('enriches old snapshot endpoints from controller source, even at depth', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-ep-'));
  try {
    const deep = path.join(root, 'modules', 'system', 'src', 'main', 'java', 'com', 'acme', 'system', 'controller');
    await mkdir(deep, { recursive: true });
    await writeFile(path.join(deep, 'SysUserController.java'), CONTROLLER);
    const endpoints = [
      { method: 'GET', path: '/system/user/list', service: 'system', auth: '登录' },
      { method: 'POST', path: '/system/user/export', service: 'system', auth: '登录' },
      { method: 'POST', path: '/system/user/login', service: 'system', auth: '登录' },
      { method: 'GET', path: '/other/thing', service: 'system', auth: '公开' },
    ];
    const enriched = await enrichEndpoints(root, endpoints);
    assert.equal(enriched[0].module, 'SysUserController');
    assert.equal(enriched[0].moduleLabel, '用户管理');
    assert.equal(enriched[0].name, '获取用户列表');
    assert.equal(enriched[0].file.endsWith('SysUserController.java'), true);
    assert.equal(enriched[1].module, 'SysUserController');
    assert.equal(enriched[2].auth, '公开');
    assert.equal(enriched[3].module, 'other');
    assert.equal(enriched[3].moduleLabel, 'other');
    assert.equal(enriched[3].name, 'thing');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
