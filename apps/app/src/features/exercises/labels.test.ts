import { describe, expect, it } from 'vitest';
import { assignedByText, noteFromText } from './labels';

describe('clinician wording on assigned routines', () => {
  it('uses the label the API provides, and the generic wording otherwise', () => {
    expect(assignedByText('Assigned by your physiotherapist')).toBe('Assigned by your physiotherapist');
    expect(assignedByText(undefined)).toBe('Assigned by your clinician');
    expect(assignedByText('  ')).toBe('Assigned by your clinician');
    expect(noteFromText('Assigned by your physiotherapist')).toBe('Note from your physiotherapist');
    expect(noteFromText('Assigned by your clinician')).toBe('Note from your clinician');
    expect(noteFromText(undefined)).toBe('Note from your clinician');
  });
});
