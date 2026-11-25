import { beforeEach, describe, expect, it, vi } from 'vitest';

type Mod = typeof import('@src/ui/i18n');

async function fresh(): Promise<Mod> {
  vi.resetModules();
  return import('@src/ui/i18n');
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  document.documentElement.lang = '';
  document.documentElement.dir = '';
});

describe('translation lookup', () => {
  it('returns the English text unchanged while English is active', async () => {
    const m = await fresh();
    m.registerTable('en', { Save: 'Other' });
    expect(m.language()).toBe('en');
    expect(m.t('Save')).toBe('Save');
  });

  it('translates through the active table and keeps unknown text in English', async () => {
    const m = await fresh();
    m.registerTable('fr', { Save: 'Enregistrer' });
    expect(await m.setLanguage('fr')).toBe(true);
    expect(m.t('Save')).toBe('Enregistrer');
    expect(m.t('Open')).toBe('Open');
  });

  it('keeps a trailing ellipsis or colon on a translation of the bare text', async () => {
    const m = await fresh();
    m.registerTable('fr', { Save: 'Enregistrer', Name: 'Nom', 'Wait...': 'Attendez...' });
    await m.setLanguage('fr');
    expect(m.t('Save...')).toBe('Enregistrer...');
    expect(m.t('Name:')).toBe('Nom:');
    expect(m.t('Name::')).toBe('Name::');
    expect(m.t('Other...')).toBe('Other...');
  });

  it('falls back to the full text with its tail when only that is in the table', async () => {
    const m = await fresh();
    m.registerTable('fr', { 'Loading...': 'Chargement en cours' });
    await m.setLanguage('fr');
    expect(m.t('Loading...')).toBe('Chargement en cours');
  });

  it('uses the base language table for a regional language', async () => {
    const m = await fresh();
    m.registerTable('pt', { Save: 'Salvar', Open: 'Abrir' });
    m.registerTable('pt-PT', { Save: 'Guardar' });
    expect(await m.setLanguage('pt-PT')).toBe(true);
    expect(m.t('Save')).toBe('Guardar');
    expect(m.t('Open')).toBe('Abrir');
  });

  it('merges a second table into the first for the same language', async () => {
    const m = await fresh();
    m.registerTable('fr', { Save: 'Enregistrer', Open: 'Ouvrir' });
    m.registerTable('fr', { Open: 'Ouvrir le fichier' });
    await m.setLanguage('fr');
    expect(m.t('Save')).toBe('Enregistrer');
    expect(m.t('Open')).toBe('Ouvrir le fichier');
  });
});

describe('plural text', () => {
  it('picks the singular only for exactly one and fills in the number', async () => {
    const m = await fresh();
    expect(m.tn(1, '{n} file', '{n} files')).toBe('1 file');
    expect(m.tn(0, '{n} file', '{n} files')).toBe('0 files');
    expect(m.tn(2, '{n} file', '{n} files')).toBe('2 files');
  });

  it('formats large numbers for the active language', async () => {
    const m = await fresh();
    expect(m.tn(12345, '{n} file', '{n} files')).toBe('12,345 files');
    m.registerTable('de', { '{n} files': '{n} Dateien' });
    await m.setLanguage('de');
    expect(m.tn(12345, '{n} file', '{n} files')).toBe('12.345 Dateien');
  });
});

describe('switching language', () => {
  it('refuses a language with no table or loader and stays on the current one', async () => {
    const m = await fresh();
    expect(await m.setLanguage('xx')).toBe(false);
    expect(m.language()).toBe('en');
    expect(localStorage.getItem('formcraft.language')).toBeNull();
  });

  it('loads a table through its loader once and remembers the choice', async () => {
    const m = await fresh();
    const loader = vi.fn(async () => ({ Save: 'Speichern' }));
    m.registerLoader('de', loader);
    expect(await m.setLanguage('de')).toBe(true);
    await m.setLanguage('en');
    await m.setLanguage('de');
    expect(loader).toHaveBeenCalledTimes(1);
    expect(m.t('Save')).toBe('Speichern');
    expect(localStorage.getItem('formcraft.language')).toBe('de');
  });

  it('refuses a language whose loader fails', async () => {
    const m = await fresh();
    m.registerLoader('de', async () => {
      throw new Error('missing');
    });
    expect(await m.setLanguage('de')).toBe(false);
    expect(m.language()).toBe('en');
  });

  it('lets the latest request win when an earlier load finishes late', async () => {
    const m = await fresh();
    let release: (v: Record<string, string>) => void = () => undefined;
    m.registerLoader('de', () => new Promise((res) => (release = res)));
    m.registerTable('fr', { Save: 'Enregistrer' });
    const slow = m.setLanguage('de');
    expect(await m.setLanguage('fr')).toBe(true);
    release({ Save: 'Speichern' });
    expect(await slow).toBe(false);
    expect(m.language()).toBe('fr');
  });

  it('sets the page language and writing direction', async () => {
    const m = await fresh();
    m.registerTable('ar', { Save: 'x' });
    await m.setLanguage('ar-EG');
    expect(document.documentElement.lang).toBe('ar-EG');
    expect(document.documentElement.dir).toBe('rtl');
    m.registerTable('fr', {});
    await m.setLanguage('fr');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('notifies listeners on a change, keeps going past a failing one, and stops after unsubscribe', async () => {
    const m = await fresh();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    m.registerTable('fr', {});
    const good = vi.fn();
    m.onLanguage(() => {
      throw new Error('bad');
    });
    const off = m.onLanguage(good);
    await m.setLanguage('fr');
    await m.setLanguage('fr');
    expect(good).toHaveBeenCalledTimes(1);
    off();
    await m.setLanguage('en');
    expect(good).toHaveBeenCalledTimes(1);
  });

  it('relabels marked elements when the language changes', async () => {
    const m = await fresh();
    document.body.innerHTML =
      '<span data-en="Save">Save</span><button data-en-title="Close" title="Close" aria-label="Close"></button><input data-en-ph="Search">';
    m.registerTable('fr', { Save: 'Enregistrer', Close: 'Fermer', Search: 'Chercher' });
    await m.setLanguage('fr');
    expect(document.querySelector('span')?.textContent).toBe('Enregistrer');
    const btn = document.querySelector('button') as HTMLButtonElement;
    expect(btn.title).toBe('Fermer');
    expect(btn.getAttribute('aria-label')).toBe('Fermer');
    expect((document.querySelector('input') as HTMLInputElement).placeholder).toBe('Chercher');
  });

  it('does not add an aria label where there was none', async () => {
    const m = await fresh();
    document.body.innerHTML = '<button data-en-title="Close"></button>';
    m.registerTable('fr', { Close: 'Fermer' });
    await m.setLanguage('fr');
    const btn = document.querySelector('button') as HTMLButtonElement;
    expect(btn.title).toBe('Fermer');
    expect(btn.hasAttribute('aria-label')).toBe(false);
  });
});

describe('starting up', () => {
  it('stays in English when nothing is saved', async () => {
    const m = await fresh();
    await m.startLanguage();
    expect(m.language()).toBe('en');
  });

  it('restores a saved language that has a table', async () => {
    localStorage.setItem('formcraft.language', 'he');
    const m = await fresh();
    m.registerTable('he', { Save: 'S' });
    await m.startLanguage();
    expect(m.language()).toBe('he');
    expect(m.t('Save')).toBe('S');
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('stays in English when the saved language cannot be loaded', async () => {
    localStorage.setItem('formcraft.language', 'de');
    const m = await fresh();
    m.registerLoader('de', async () => {
      throw new Error('gone');
    });
    await m.startLanguage();
    expect(m.language()).toBe('en');
    localStorage.setItem('formcraft.language', 'zz');
    await m.startLanguage();
    expect(m.language()).toBe('en');
  });
});
