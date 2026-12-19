// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

interface Voice {
  key: string;
  label: string;
  voiceId: string;
}
interface VoicePackModule {
  ATTRIBUTION: string;
  DEFAULT_PACK_VOICES: Voice[];
  resolvePackVoices(raw?: string): Voice[];
  planJobs(o: { cues: { id: string; text: string }[]; voices: Voice[]; outDir: string; force?: boolean; exists?: (p: string) => boolean }): { path: string }[];
  completeCueIds(o: { cues: { id: string }[]; voices: Voice[]; outDir: string; exists?: (p: string) => boolean }): string[];
  buildManifest(o: { model: string; voices: Voice[]; cueIds: string[]; generatedAt?: string }): Record<string, unknown>;
  writeManifest(dir: string, manifest: Record<string, unknown>): string;
  isMp3(bytes: Uint8Array): boolean;
  loadEnvFile(path: string, env: Record<string, string | undefined>): boolean;
  loadCues(): Cue[];
  isPackCue(cue: Cue): boolean;
  cuesToGenerate(cues: Cue[], only?: string[]): { cues: Cue[]; skipped: string[] };
}
interface Cue {
  id: string;
  text: string;
  pack?: boolean;
}

// Non-literal specifiers: the scripts are plain .mjs (no type declarations), loaded at runtime only.
const scriptUrl = (name: string): string => new URL(`../../../../../scripts/${name}`, import.meta.url).href;
const load = async (): Promise<VoicePackModule> => (await import(/* @vite-ignore */ scriptUrl('generate-voice-cues.mjs'))) as VoicePackModule;

const tmp = mkdtempSync(join(tmpdir(), 'mg-voice-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('voice-cue pack generator (no network)', () => {
  it('writes the manifest shape the AudioCoach reads', async () => {
    const m = await load();
    const voices = m.DEFAULT_PACK_VOICES;
    const manifest = m.buildManifest({ model: 'eleven_flash_v2_5', voices, cueIds: ['knees_aligned', 'set_complete'], generatedAt: '2026-12-15T00:00:00.000Z' });
    const path = m.writeManifest(tmp, manifest);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
      model: 'eleven_flash_v2_5',
      generatedAt: '2026-12-15T00:00:00.000Z',
      attribution: 'Voice by ElevenLabs',
      voices: voices.map((v) => ({ key: v.key, label: v.label, voiceId: v.voiceId })),
      cues: ['knees_aligned', 'set_complete'],
    });
  });

  it('plans only missing files and lists only cues complete for every voice', async () => {
    const m = await load();
    const voices = m.DEFAULT_PACK_VOICES;
    const cues = [
      { id: 'a', text: 'A.' },
      { id: 'b', text: 'B.' },
    ];
    const present = new Set([join('out', voices[0].key, 'a.mp3'), join('out', voices[1].key, 'a.mp3'), join('out', voices[0].key, 'b.mp3')]);
    const exists = (p: string): boolean => present.has(p);
    expect(m.planJobs({ cues, voices, outDir: 'out', exists }).map((j) => j.path)).toEqual([join('out', voices[1].key, 'b.mp3')]);
    expect(m.planJobs({ cues, voices, outDir: 'out', exists, force: true })).toHaveLength(4);
    expect(m.completeCueIds({ cues, voices, outDir: 'out', exists })).toEqual(['a']);
  });

  it('uses two voices, topping up a one-voice allow-list from the defaults', async () => {
    const m = await load();
    expect(m.resolvePackVoices(undefined).map((v) => v.key)).toEqual(['sarah', 'george']);
    expect(m.resolvePackVoices('[{"id":"EXAVITQu4vr4xnSDxMaL","label":"Sarah"}]').map((v) => v.key)).toEqual(['sarah', 'george']);
    expect(m.resolvePackVoices('[{"id":"AbCdEfGhIjKlMnOp1234","label":"Coach Kim"}]')).toEqual([
      { key: 'coach', label: 'Coach Kim', voiceId: 'AbCdEfGhIjKlMnOp1234' },
      m.DEFAULT_PACK_VOICES[0],
    ]);
  });

  it('detects MP3 data and loads env files without overriding or echoing values', async () => {
    const m = await load();
    expect(m.isMp3(new Uint8Array([0x49, 0x44, 0x33, 4]))).toBe(true);
    expect(m.isMp3(new Uint8Array([0xff, 0xfb, 0x90, 0x64]))).toBe(true);
    expect(m.isMp3(new TextEncoder().encode('{"detail":'))).toBe(false);
    const envPath = join(tmp, 'test.env');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(envPath, '﻿# comment = x\nELEVENLABS_API_KEY=abc\nGEMINI_API_KEY=\nELEVENLABS_MODEL_ID="eleven_flash_v2_5"\n');
    const env: Record<string, string | undefined> = { ELEVENLABS_API_KEY: 'keep' };
    expect(m.loadEnvFile(envPath, env)).toBe(true);
    expect(env).toEqual({ ELEVENLABS_API_KEY: 'keep', ELEVENLABS_MODEL_ID: 'eleven_flash_v2_5' });
  });

  it('skips device-voice-only cues unless they are named explicitly', async () => {
    const m = await load();
    const cues: Cue[] = [
      { id: 'a', text: 'A.' },
      { id: 'b', text: 'B.', pack: false },
      { id: 'c', text: 'C.', pack: true },
    ];
    expect(m.cuesToGenerate(cues)).toEqual({ cues: [cues[0], cues[2]], skipped: ['b'] });
    expect(m.cuesToGenerate(cues, ['b']).cues).toEqual([cues[1]]);
    // the real catalogue: rest_over has no recorded audio on purpose (the device voice speaks it)
    expect(m.loadCues().find((c) => c.id === 'rest_over')).toMatchObject({ pack: false });
    expect(m.cuesToGenerate(m.loadCues()).skipped).toContain('rest_over');
  });

  it('covers every catalogued pack cue in the committed pack (device-voice-only cues excluded)', async () => {
    const m = await load();
    const manifest = JSON.parse(readFileSync(new URL('../../../public/voice/manifest.json', import.meta.url), 'utf8')) as { cues: string[]; voices: Voice[]; attribution: string };
    expect(manifest.attribution).toBe(m.ATTRIBUTION);
    expect(manifest.voices).toHaveLength(2);
    const catalogue = m.loadCues();
    expect([...manifest.cues].sort()).toEqual(catalogue.filter((c) => m.isPackCue(c)).map((c) => c.id).sort());
    for (const c of catalogue.filter((x) => !m.isPackCue(x))) expect(manifest.cues, c.id).not.toContain(c.id);
    for (const v of manifest.voices) {
      const bytes = readFileSync(new URL(`../../../public/voice/${v.key}/${manifest.cues[0]}.mp3`, import.meta.url));
      expect(bytes.length).toBeGreaterThan(1000);
      expect(m.isMp3(bytes)).toBe(true);
    }
  });
});
