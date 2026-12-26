import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { ItemsChanged } from '@/lib/ipc/data';
import type { Finding, FindingAction, FindingsApi, Project } from '@/lib/ipc/findings';
import { expectAccessible } from '@/test/a11y';
import { aFinding, aPicture, aProject } from '@/test/findings';
import { FindingsSection } from './FindingsSection';
import { MAX_FILES, useFindings } from './useFindings';

function makeApi(findings: Finding[], projects: Project[] = [aProject('p1', 'New checkout')]) {
  let changed: (change: ItemsChanged) => void = () => {};
  const api = {
    any: vi.fn(() => Promise.resolve(findings.length > 0)),
    list: vi.fn(() => Promise.resolve(findings)),
    act: vi.fn((_id: string, action: FindingAction) =>
      Promise.resolve(aFinding({ state: action.do === 'close' ? 'done' : 'open' })),
    ),
    remove: vi.fn(() => Promise.resolve()),
    restore: vi.fn(() => Promise.resolve(aFinding())),
    picture: vi.fn(() => Promise.resolve('data:image/jpeg;base64,AA')),
    projects: vi.fn(() => Promise.resolve(projects)),
    renameProject: vi.fn((id: string, name: string) => Promise.resolve(aProject(id, name))),
    removeProject: vi.fn(() => Promise.resolve()),
    capture: vi.fn(() => Promise.resolve()),
    openCard: vi.fn(() => Promise.resolve()),
    addPicture: vi.fn(() => Promise.resolve(aFinding({ id: 'new', state: 'draft' }))),
    copy: vi.fn(() => Promise.resolve(true)),
    openPage: vi.fn(() => Promise.resolve()),
    onChanged: vi.fn((callback: (change: ItemsChanged) => void) => {
      changed = callback;
      return Promise.resolve(() => {});
    }),
  } satisfies FindingsApi;
  return { api, emit: (change: ItemsChanged) => changed(change) };
}

function Harness({ api, active = true }: { api: FindingsApi; active?: boolean }) {
  const state = useFindings(api, 'work', active);
  return (
    <>
      <output data-testid="any">{String(state.any)}</output>
      {active && <FindingsSection state={state} spaceName="Work" />}
    </>
  );
}

const png = (name = 'a.png') => new File([new Uint8Array([1])], name, { type: 'image/png' });
const menuOf = async (title: string, item: string) => {
  await userEvent.click(await screen.findByRole('button', { name: `More for “${title}”` }));
  await userEvent.click(screen.getByRole('menuitem', { name: item }));
};

describe('the Findings tab', () => {
  beforeEach(() => i18n.changeLanguage('en'));

  it('groups by project and moves between the views', async () => {
    const { api } = makeApi([
      aFinding({ id: '1', projectId: 'p1', title: 'Open one', picture: aPicture() }),
      aFinding({ id: '2', title: 'Fixed one', state: 'fixed' }),
      aFinding({ id: '3', title: 'Done one', state: 'done' }),
      aFinding({ id: '4', title: '', state: 'draft' }),
    ]);
    const { container } = render(<Harness api={api} />);
    expect(await screen.findByRole('heading', { name: 'New checkout' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Drafts' })).toBeInTheDocument();
    expect(screen.queryByText('Fixed one')).toBeNull();
    await expectAccessible(container);
    await userEvent.click(screen.getByRole('button', { name: 'Ready to check, 1' }));
    expect(screen.getByText('Fixed one')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done, 1' }));
    expect(screen.getByText('Done one')).toBeInTheDocument();
  });

  it('reads the list only while it is shown, but always knows whether there is any', async () => {
    const { api, emit } = makeApi([aFinding()]);
    render(<Harness api={api} active={false} />);
    await waitFor(() => expect(screen.getByTestId('any')).toHaveTextContent('true'));
    expect(api.list).not.toHaveBeenCalled();
    act(() => emit({ entity: 'todo', ids: [] }));
    act(() => emit({ entity: 'finding', ids: [] }));
    await waitFor(() => expect(api.any).toHaveBeenCalledTimes(2));
  });

  it('offers only the steps the state allows', async () => {
    const { api } = makeApi([aFinding({ id: '1', title: 'One', state: 'fixed' })]);
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Ready to check, 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'More for “One”' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Edit',
      'Done',
      'Still wrong',
      'Take back “fixed”',
      'Copy for an AI agent',
      'Delete',
    ]);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Still wrong' }));
    expect(api.act).toHaveBeenCalledWith('1', { do: 'return', note: '' });
  });

  it('opens the page a finding was seen on, when it is a web address', async () => {
    const { api } = makeApi([
      aFinding({ id: '1', title: 'One', address: 'https://shop.test/cart' }),
      aFinding({ id: '2', title: 'Two', address: 'the second screen' }),
    ]);
    render(<Harness api={api} />);
    expect(await screen.findByText(/shop\.test\/cart/)).toBeInTheDocument();
    await menuOf('One', 'Open the page');
    expect(api.openPage).toHaveBeenCalledWith('https://shop.test/cart');
    await userEvent.click(screen.getByRole('button', { name: 'More for “Two”' }));
    expect(screen.queryByRole('menuitem', { name: 'Open the page' })).toBeNull();
  });

  it('deletes with a way back', async () => {
    const { api } = makeApi([aFinding({ title: 'One' })]);
    render(<Harness api={api} />);
    await menuOf('One', 'Delete');
    expect(api.remove).toHaveBeenCalledWith('f1');
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(api.restore).toHaveBeenCalledWith('f1');
  });

  it('asks before a project is deleted, and renames it in place', async () => {
    const { api } = makeApi([aFinding({ projectId: 'p1' })]);
    render(<Harness api={api} />);
    const more = () => screen.findByRole('button', { name: 'More for New checkout' });
    await userEvent.click(await more());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const field = screen.getByRole('textbox', { name: 'Name of the project' });
    await userEvent.clear(field);
    await userEvent.type(field, 'Checkout 2{Enter}');
    expect(api.renameProject).toHaveBeenCalledWith('p1', 'Checkout 2');
    await userEvent.click(await more());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete project' }));
    expect(api.removeProject).not.toHaveBeenCalled();
    await userEvent.click(
      within(screen.getByText(/Its findings stay/).parentElement as HTMLElement).getByRole(
        'button',
        { name: 'Delete project' },
      ),
    );
    expect(api.removeProject).toHaveBeenCalledWith('p1');
  });

  it('copies the whole project for an agent, also what is not on the screen yet', async () => {
    const many = Array.from({ length: 70 }, (_, at) =>
      aFinding({ id: `f${at}`, projectId: 'p1', title: `Number ${at}` }),
    );
    const { api } = makeApi(many);
    render(<Harness api={api} />);
    await screen.findByText('Number 0');
    expect(screen.queryByText('Number 69')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'More for New checkout' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Copy for an AI agent' }));
    expect(await screen.findByText('70 findings copied')).toBeInTheDocument();
    expect(api.copy).toHaveBeenCalledWith(expect.stringContaining('70. [Issue] Number 69'));
    await userEvent.type(screen.getByRole('searchbox'), 'number 69');
    expect(await screen.findByText('Number 69')).toBeInTheDocument();
  });

  it('opens the card of one added picture, and makes drafts of several', async () => {
    const { api } = makeApi([]);
    const { container } = render(<Harness api={api} />);
    await screen.findByText(/See something odd/);
    const file = container.querySelector('input[type=file]') as HTMLInputElement;
    fireEvent.change(file, { target: { files: [png()] } });
    await waitFor(() => expect(api.openCard).toHaveBeenCalledWith('new'));
    fireEvent.drop(screen.getByText(/See something odd/), {
      dataTransfer: { files: [png(), png('b.png'), new File(['x'], 'x.txt')], types: ['Files'] },
    });
    await waitFor(() => expect(api.addPicture).toHaveBeenCalledTimes(3));
    expect(api.openCard).toHaveBeenCalledTimes(1);
  });

  it('takes a pasted picture, says what cannot be opened, and stops at the limit', async () => {
    const { api } = makeApi([]);
    render(<Harness api={api} />);
    await screen.findByText(/See something odd/);
    api.addPicture.mockRejectedValueOnce({ code: 'invalid', field: 'picture', reason: 'invalid' });
    fireEvent.paste(document.body, { clipboardData: { files: [png()] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('not a picture Pewit can open');
    fireEvent.paste(document.body, {
      clipboardData: { files: Array.from({ length: MAX_FILES + 3 }, () => png()) },
    });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Up to 20'));
    expect(api.addPicture).toHaveBeenCalledTimes(1 + MAX_FILES);
  });

  it('takes a picture of the screen, or starts without one', async () => {
    const { api } = makeApi([]);
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'New finding' }));
    expect(api.capture).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Write without a picture' }));
    expect(api.openCard).toHaveBeenCalledWith();
  });
});
