import { performReactRefresh } from 'react-refresh/runtime';
import { rs } from 'rstack/test';
import { enqueueUpdate, executeRuntime } from '../client/refreshUtils.js';

rs.mock('react-refresh/runtime', () => ({
  getFamilyByType: (type: unknown) =>
    typeof type === 'function' ? type : undefined,
  isLikelyComponentType: (type: unknown) => typeof type === 'function',
  performReactRefresh: rs.fn(),
  register: () => {},
}));

afterEach(() => {
  rs.useRealTimers();
  rs.resetAllMocks();
});

it.each([true, false])(
  'preserves pending callbacks (first call has callback: %s)',
  (hasFirstCallback) => {
    rs.useFakeTimers();
    const calls: string[] = [];
    rs.mocked(performReactRefresh).mockImplementation(() => {
      calls.push('refresh');
    });

    enqueueUpdate(hasFirstCallback ? () => calls.push('first') : undefined);
    rs.advanceTimersByTime(10);
    enqueueUpdate(() => calls.push('second'));
    expect(calls).toEqual([]);

    rs.advanceTimersByTime(20);
    const expected = hasFirstCallback
      ? ['refresh', 'first', 'second']
      : ['refresh', 'second'];
    expect(calls).toEqual(expected);

    enqueueUpdate();
    rs.advanceTimersByTime(30);
    expect(calls).toEqual([...expected, 'refresh']);
  },
);

it('releases the previous exports once a hot update has compared them', () => {
  rs.useFakeTimers();
  const runVersion = (
    moduleExports: Record<string, unknown>,
    data?: Record<string, unknown>,
  ) => {
    const disposeHandlers: Array<(data: Record<string, unknown>) => void> = [];
    const hot = {
      data,
      accept: () => {},
      dispose: (handler: (data: Record<string, unknown>) => void) => {
        disposeHandlers.push(handler);
      },
      invalidate: rs.fn(),
    };
    executeRuntime(moduleExports, 'module-id', hot);
    const dispose = () => {
      const nextData = {};
      for (const handler of disposeHandlers) {
        handler(nextData);
      }
      return nextData;
    };
    return { hot, dispose };
  };

  const Component = () => null;
  const firstExports = { default: Component };
  const first = runVersion(firstExports);

  // Same boundary signature: the update is accepted and the old exports are released.
  const second = runVersion({ default: Component }, first.dispose());
  rs.advanceTimersByTime(30);
  expect(second.hot.invalidate).not.toHaveBeenCalled();
  expect(performReactRefresh).toHaveBeenCalledTimes(1);
  expect(second.hot.data).toEqual({});

  // Changed boundary signature: the previous exports are compared, then released.
  const third = runVersion(
    { default: Component, Other: () => null },
    second.dispose(),
  );
  expect(third.hot.invalidate).toHaveBeenCalledTimes(1);
  expect(third.hot.data).toEqual({});

  // No longer a boundary: the previous exports still invalidate, then are released.
  const fourth = runVersion({ value: 1 }, third.dispose());
  expect(fourth.hot.invalidate).toHaveBeenCalledTimes(1);
  expect(fourth.hot.data).toEqual({});
});
