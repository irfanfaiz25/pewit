import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ModalLayer } from './ModalLayer';
import { ModalHostContext, useModalHost } from './modalHost';

/** A window that draws its content in a part of itself, as the notch does. */
function Window() {
  const { host, ref, open } = useModalHost();
  const [shown, setShown] = useState(false);
  return (
    <>
      <button onClick={() => setShown(!shown)}>Share</button>
      <p>{open ? 'full height' : 'as high as its content'}</p>
      <div ref={ref} data-testid="host" />
      <ModalHostContext.Provider value={host}>
        {shown && <ModalLayer>Create link</ModalLayer>}
      </ModalHostContext.Provider>
    </>
  );
}

it('draws a dialog in the part its window gives it, which has its full height meanwhile', () => {
  render(<Window />);
  expect(screen.getByText('as high as its content')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Share'));
  expect(screen.getByTestId('host')).toHaveTextContent('Create link');
  expect(screen.getByText('full height')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Share'));
  expect(screen.getByTestId('host')).toBeEmptyDOMElement();
  expect(screen.getByText('as high as its content')).toBeInTheDocument();
});

it('covers the whole window where there is no such part', () => {
  render(<ModalLayer>Create link</ModalLayer>);
  expect(screen.getByText('Create link').parentElement).toBe(document.body);
});
