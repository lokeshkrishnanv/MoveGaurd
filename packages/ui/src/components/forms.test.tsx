import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Checkbox } from './Checkbox';
import { RadioGroup } from './RadioGroup';
import { SegmentedControl } from './SegmentedControl';
import { Select } from './Select';
import { Switch } from './Switch';
import { TextField } from './TextField';

afterEach(cleanup);

/** Texts of the elements referenced by aria-describedby, in order. */
function descriptions(el: Element): string[] {
  return (el.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? `<missing #${id}>`);
}

describe('<TextField>', () => {
  it('links the hint and the error with aria-describedby and flags aria-invalid', () => {
    render(<TextField label="Email" hint="We only use it to sign you in." error="Enter an email address like name@example.com." />);
    const input = screen.getByRole('textbox', { name: 'Email' });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(descriptions(input)).toEqual(['We only use it to sign you in.', 'Error: Enter an email address like name@example.com.']);
  });

  it('has no error wiring without an error', () => {
    render(<TextField label="Display name" />);
    const input = screen.getByRole('textbox', { name: 'Display name' });
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.hasAttribute('aria-describedby')).toBe(false);
  });

  it('keeps a caller-provided aria-describedby and marks optional fields', () => {
    render(
      <>
        <p id="extra">Shown on reports.</p>
        <TextField label="Club" optional aria-describedby="extra" />
      </>,
    );
    const input = screen.getByRole('textbox', { name: /^Club/ });
    expect(document.querySelector(`label[for="${input.id}"]`)?.textContent).toBe('Club (optional)');
    expect(descriptions(input)).toEqual(['Shown on reports.']);
  });

  it('shows and hides a password with a named toggle and announces the state', async () => {
    const user = userEvent.setup();
    render(<TextField label="Password" type="password" defaultValue="hunter22" />);
    const input = screen.getByLabelText('Password') as HTMLInputElement;
    expect(input.type).toBe('password');

    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle.getAttribute('aria-controls')).toBe(input.id);
    await user.click(toggle);
    expect(input.type).toBe('text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toBe(toggle);
    expect(await screen.findByText('Your password is visible')).toBeTruthy();

    await user.click(toggle);
    expect(input.type).toBe('password');
    expect(await screen.findByText('Your password is hidden')).toBeTruthy();
  });

  it('hides a revealed password again when its form submits', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault());
    render(
      <form onSubmit={(e) => onSubmit(e.nativeEvent as SubmitEvent)}>
        <TextField label="Password" type="password" defaultValue="hunter22" />
        <button type="submit">Sign in</button>
      </form>,
    );
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect((screen.getByLabelText('Password') as HTMLInputElement).type).toBe('text');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onSubmit).toHaveBeenCalled();
    expect((screen.getByLabelText('Password') as HTMLInputElement).type).toBe('password');
  });
});

describe('<RadioGroup>', () => {
  const options = [
    { value: 'beginner', label: 'Beginner' },
    { value: 'intermediate', label: 'Intermediate' },
    { value: 'coached', label: 'Coached', disabled: true },
    { value: 'advanced', label: 'Advanced' },
  ];

  it('has a single tab stop and moves selection with the arrow keys, skipping disabled options', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<RadioGroup label="Experience" options={options} defaultValue="intermediate" onChange={onChange} />);
    const group = screen.getByRole('radiogroup', { name: 'Experience' });
    const radios = screen.getAllByRole('radio');
    expect(group).toBeTruthy();
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1, -1]);

    await user.tab();
    expect(document.activeElement).toBe(radios[1]);

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(radios[3]);
    expect(radios[3].getAttribute('aria-checked')).toBe('true');
    expect(radios[1].getAttribute('aria-checked')).toBe('false');
    expect(onChange).toHaveBeenLastCalledWith('advanced');

    await user.keyboard('{ArrowDown}'); // wraps to the first option
    expect(document.activeElement).toBe(radios[0]);
    expect(onChange).toHaveBeenLastCalledWith('beginner');

    await user.keyboard('{ArrowUp}'); // wraps back to the last enabled option
    expect(document.activeElement).toBe(radios[3]);

    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(radios[0]);
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(radios[3]);
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, -1, -1, 0]);
  });

  it('associates the error and submits the value through a hidden input', () => {
    const { container } = render(
      <RadioGroup label="Side" name="side" error="Choose a side." options={[{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} defaultValue="left" />,
    );
    const group = screen.getByRole('radiogroup', { name: 'Side' });
    expect(group.getAttribute('aria-invalid')).toBe('true');
    expect(descriptions(group)).toEqual(['Error: Choose a side.']);
    expect((container.querySelector('input[type="hidden"][name="side"]') as HTMLInputElement).value).toBe('left');
  });
});

describe('other controls', () => {
  it('SegmentedControl behaves as a radio group', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <SegmentedControl
        aria-label="Range"
        options={[
          { value: '7d', label: '7 days' },
          { value: '30d', label: '30 days' },
        ]}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('radiogroup', { name: 'Range' })).toBeTruthy();
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: '30 days' }).getAttribute('aria-checked')).toBe('true');
    expect(onChange).toHaveBeenCalledWith('30d');
  });

  it('Switch is a named role="switch" that toggles with Space', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Switch label="Voice coaching" description="Spoken cues." onCheckedChange={onCheckedChange} />);
    const control = screen.getByRole('switch', { name: 'Voice coaching' });
    expect(control.getAttribute('aria-checked')).toBe('false');
    expect(descriptions(control)).toEqual(['Spoken cues.']);
    control.focus();
    await user.keyboard(' ');
    expect(control.getAttribute('aria-checked')).toBe('true');
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('Checkbox supports the mixed state and error association', () => {
    render(<Checkbox label="Select all" indeterminate error="Select at least one exercise." />);
    const box = screen.getByRole('checkbox', { name: 'Select all' }) as HTMLInputElement;
    expect(box.indeterminate).toBe(true);
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(descriptions(box)).toEqual(['Error: Select at least one exercise.']);
  });

  it('Select keeps native semantics with label, placeholder and error', () => {
    render(<Select label="Camera" placeholder="Choose a camera" error="Choose a camera." options={[{ value: 'rear', label: 'Rear camera' }]} />);
    const select = screen.getByRole('combobox', { name: 'Camera' }) as HTMLSelectElement;
    expect(select.options).toHaveLength(2);
    expect(select.value).toBe('');
    expect(descriptions(select)).toEqual(['Error: Choose a camera.']);
  });
});
