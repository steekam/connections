import { expect, test, vi } from 'vitest'
import { createUndoStack } from '../src/state/undo'

const setup = (limit?: number) => {
  const buttons: (() => void)[] = []
  const hide = vi.fn()
  const stack = createUndoStack({
    limit,
    notify: (_message, onUndo) => {
      buttons.push(onUndo)
      return hide
    },
  })
  return { stack, buttons, hide }
}

test('undoLast runs the newest entry first and hides its message', async () => {
  const { stack, hide } = setup()
  const done: string[] = []
  stack.push({ message: 'first', undo: () => void done.push('first') })
  stack.push({ message: 'second', undo: () => void done.push('second') })
  await stack.undoLast()
  await stack.undoLast()
  expect(done).toEqual(['second', 'first'])
  expect(hide).toHaveBeenCalledTimes(2)
  expect(await stack.undoLast()).toBe(false)
})

test('an Undo button works once', () => {
  const { stack, buttons } = setup()
  const undo = vi.fn()
  stack.push({ message: 'added', undo })
  buttons[0]!()
  buttons[0]!()
  expect(undo).toHaveBeenCalledOnce()
  expect(stack.size).toBe(0)
})

test('the oldest entry drops when the stack is full', () => {
  const { stack, buttons } = setup(1)
  const oldest = vi.fn()
  stack.push({ message: 'old', undo: oldest })
  stack.push({ message: 'new', undo: () => {} })
  buttons[0]!()
  expect(oldest).not.toHaveBeenCalled()
  expect(stack.size).toBe(1)
})
