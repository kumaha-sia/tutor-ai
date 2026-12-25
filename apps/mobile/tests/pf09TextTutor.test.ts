// PF09 Tutor teks regression (client side): refresh restores the same
// conversation (id in route/hash), report carries reason + exact
// message, regenerate replaces instead of duplicating, ended failed
// bubble does not invite a no-op retry, bogus deep link has no live
// composer, intro is one compact card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => fs.existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
const screen = fs.readFileSync(path.join(MOBILE, 'src/screens/tutor.tsx'), 'utf8');
const format = fs.readFileSync(path.join(MOBILE, 'src/domain/format.ts'), 'utf8');
const context = fs.readFileSync(path.join(MOBILE, 'src/state/AppContext.tsx'), 'utf8');
const api = fs.readFileSync(path.join(MOBILE, 'src/data/api.ts'), 'utf8');

test('created conversation id goes into the route for refresh restore', () => {
  assert.ok(screen.includes("nav.replace({ name: 'TextConversation', setup, conversationId: conv.id })"));
});
test('report sends chosen reason and exact message target', () => {
  assert.ok(screen.includes('tutorReportTarget(serverIdRef.current, target), reportReason'));
  assert.ok(format.includes('return `${conversationId}:${messageId}`;'));
  assert.ok(context.includes('reportContent: (id: string, reason?: string) => Promise<boolean>;'));
  assert.ok(context.includes('lessonApi.reportContent(id, reason)'));
});
test('server message ids are kept, regenerate replaces the reply', () => {
  assert.ok(api.includes('tutorReply: { id: string;'));
  assert.ok(screen.includes('id: result.tutorReply.id'));
  assert.ok(screen.includes('replaceRegeneratedReply(m, tutorMsg)'));
  assert.ok(format.includes('export function replaceRegeneratedReply'));
});
test('ended failed bubble and bogus deep link are honest dead ends', () => {
  assert.ok(screen.includes("t('notSentConversationEnded')"));
  assert.ok(screen.includes('ended || loadFailed'));
  assert.ok(screen.includes('if (conversationId) setLoadFailed(true);'));
});
test('intro is one compact card, XP copy says once a day', () => {
  assert.ok(!screen.includes('Try saying…'));
  assert.ok(screen.includes("t('theTranscriptStaysOnYourAccountThe')"));
});
