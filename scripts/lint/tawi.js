// Repo-specific checks. Each one states a convention that would otherwise be prose in
// docs/coding-standards.md. Anything the linter cannot see belongs in that file instead.

const TAG_SNIFF_EXEMPT = 'apps/app/src/account/api.ts'

/** `ok: true` or `ok: false`, read from whichever literal node shape the parser gives us. */
const okValueOf = (member) => {
  if (member.type !== 'TSPropertySignature' || member.computed) return undefined
  const key = member.key
  const name =
    key?.type === 'Identifier' ? key.name : key?.type === 'Literal' ? key.value : undefined
  if (name !== 'ok') return undefined
  const annotation = member.typeAnnotation?.typeAnnotation
  if (annotation?.type === 'TSLiteralType' && typeof annotation.literal?.value === 'boolean') {
    return annotation.literal.value
  }
  if (annotation?.type === 'TSBooleanLiteralType') return annotation.value
  return undefined
}

/** A union with one branch saying `ok: true` and another saying `ok: false` is a hand-rolled Result. */
const handRolledOk = (node) => {
  if (node.type !== 'TSUnionType') return false
  const values = node.types.flatMap((type) =>
    type.type === 'TSTypeLiteral' ? type.members.map(okValueOf).filter((v) => v !== undefined) : [],
  )
  return values.includes(true) && values.includes(false)
}

const tagSniffed = (node) =>
  node.type === 'BinaryExpression' &&
  node.operator === 'in' &&
  node.left.type === 'Literal' &&
  node.left.value === '_tag'

export default {
  meta: { name: 'tawi' },
  rules: {
    'no-local-result': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Success and failure travel as Effect Result, never as a local { ok: true } | { ok: false } union',
        },
      },
      create(context) {
        return {
          TSUnionType(node) {
            if (!handRolledOk(node)) return
            context.report({
              node,
              message:
                'Return Effect’s Result instead of a local { ok: true } | { ok: false } union. See docs/coding-standards.md.',
            })
          },
        }
      },
    },

    'no-tag-sniff': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Read an error from Effect’s typed failure channel, not by testing `_tag` on an unknown value',
        },
      },
      create(context) {
        return {
          BinaryExpression(node) {
            if (!tagSniffed(node)) return
            if (context.filename.endsWith(TAG_SNIFF_EXEMPT)) return
            context.report({
              node,
              message:
                'Do not read `_tag` off an untyped error. Type the failure channel with Effect.tapError, or catch through refusal() in apps/app/src/account/api.ts.',
            })
          },
        }
      },
    },
  },
}
