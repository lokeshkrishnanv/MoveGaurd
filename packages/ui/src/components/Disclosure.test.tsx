import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Accordion, Disclosure } from './Disclosure';

afterEach(cleanup);

describe('<Disclosure>', () => {
  it('toggles aria-expanded and the controlled panel', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Disclosure summary="What does it measure?" onOpenChange={onOpenChange}>
        <p>Joint angles and symmetry.</p>
      </Disclosure>,
    );
    const trigger = screen.getByRole('button', { name: 'What does it measure?' });
    const panel = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
    expect(panel).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(panel!.hasAttribute('hidden')).toBe(true);

    await user.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(panel!.hasAttribute('hidden')).toBe(false);
    expect(panel!.textContent).toBe('Joint angles and symmetry.');
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    trigger.focus();
    await user.keyboard('{Enter}');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(panel!.hasAttribute('hidden')).toBe(true);
  });

  it('can start open, sit inside a heading and use a stable id', () => {
    render(
      <Disclosure summary="Privacy" defaultOpen headingLevel={3} id="faq-privacy">
        <p>Video stays on your device.</p>
      </Disclosure>,
    );
    const heading = screen.getByRole('heading', { level: 3, name: 'Privacy' });
    const trigger = screen.getByRole('button', { name: 'Privacy' });
    expect(heading.contains(trigger)).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe('faq-privacy-panel');
    expect(document.getElementById('faq-privacy')).not.toBeNull();
  });
});

describe('<Accordion>', () => {
  const items = [
    { id: 'a', title: 'First', content: <p>One</p> },
    { id: 'b', title: 'Second', content: <p>Two</p> },
    { id: 'c', title: 'Third', content: <p>Three</p> },
  ];

  it('moves focus between headers with Up, Down, Home and End', async () => {
    const user = userEvent.setup();
    render(<Accordion items={items} />);
    const [first, second, third] = screen.getAllByRole('button');
    first.focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(second);
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(third);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(first);
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(third);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(first);
  });

  it('keeps one panel open when allowMultiple is false', async () => {
    const user = userEvent.setup();
    render(<Accordion items={items} allowMultiple={false} defaultValue={['a']} />);
    const [first, second] = screen.getAllByRole('button');
    expect(first.getAttribute('aria-expanded')).toBe('true');
    await user.click(second);
    expect(second.getAttribute('aria-expanded')).toBe('true');
    expect(first.getAttribute('aria-expanded')).toBe('false');
  });
});
