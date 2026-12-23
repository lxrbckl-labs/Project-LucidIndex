/**
 * Tests for `renderPromptBody` — the Liquid render behind
 * `pull_queue_item.rendered_prompt`.
 *
 * `targets.high_water_mark` is opaque jsonb: agents save a plain string
 * (`"2026-12-23T18:00:00Z"`) or an object (`{"posts":"2026-12-21"}`).
 * The object shape used to reach the prompt as the literal text
 * `[object Object]`, hiding the cutoff from the agent. These cases pin
 * how each mark shape renders. Pure function — no DB needed.
 */

import { describe, expect, it } from 'vitest'
import { type RenderContext, renderPromptBody } from './liquid-render.js'

// Same shape as the starter templates in `@lucidindex/templates`: the mark
// sits alone on an indented line.
const BODY = 'Pull posts published after the high_water_mark:\n\n  {{ high_water_mark }}\n'

function ctx(highWaterMark: unknown): RenderContext {
  return {
    creator_name: 'Example Creator',
    target_url: 'https://example.com/feed',
    high_water_mark: highWaterMark,
    cadence: 'every 6 hours',
    cross_source_n: 3,
  }
}

function expected(mark: string): string {
  return `Pull posts published after the high_water_mark:\n\n  ${mark}\n`
}

describe('renderPromptBody — high_water_mark', () => {
  it('renders a string mark verbatim', async () => {
    const out = await renderPromptBody(BODY, ctx('2026-12-23T18:00:00Z'))
    expect(out).toBe(expected('2026-12-23T18:00:00Z'))
  })

  it('renders an object mark as compact JSON, not [object Object]', async () => {
    const out = await renderPromptBody(BODY, ctx({ posts: '2026-12-21', video: '2026-12-07' }))
    expect(out).not.toContain('[object Object]')
    expect(out).toBe(expected('{"posts":"2026-12-21","video":"2026-12-07"}'))
  })

  it('renders a single-key object mark as compact JSON', async () => {
    const out = await renderPromptBody(BODY, ctx({ latest_item: '2026-12-08' }))
    expect(out).toBe(expected('{"latest_item":"2026-12-08"}'))
  })

  it('renders an array mark as compact JSON instead of concatenating it', async () => {
    const out = await renderPromptBody(BODY, ctx(['2026-12-21', { video: '2026-12-07' }]))
    expect(out).toBe(expected('["2026-12-21",{"video":"2026-12-07"}]'))
  })

  it('renders the first-run placeholder for a null mark', async () => {
    const placeholder =
      '(none — this is the first run for this target; pull everything published in the last 30 days)'
    expect(await renderPromptBody(BODY, ctx(null))).toBe(expected(placeholder))
    expect(await renderPromptBody(BODY, ctx(undefined))).toBe(expected(placeholder))
  })

  it('renders number and boolean marks as before', async () => {
    expect(await renderPromptBody(BODY, ctx(1766512800))).toBe(expected('1766512800'))
    expect(await renderPromptBody(BODY, ctx(false))).toBe(expected('false'))
  })

  it('keeps an object mark usable as an object inside the template', async () => {
    const mark = { posts: '2026-12-21', cursors: { video: '2026-12-07' } }
    // Property access still reaches the fields; a nested object prints as JSON.
    expect(await renderPromptBody('{{ high_water_mark.posts }}', ctx(mark))).toBe('2026-12-21')
    expect(await renderPromptBody('{{ high_water_mark.cursors }}', ctx(mark))).toBe(
      '{"video":"2026-12-07"}',
    )
    // The `json` filter the module docs point at is not double-encoded.
    expect(await renderPromptBody('{{ high_water_mark | json }}', ctx(mark))).toBe(
      '{"posts":"2026-12-21","cursors":{"video":"2026-12-07"}}',
    )
    // Iteration still sees key/value pairs.
    expect(
      await renderPromptBody(
        '{% for pair in high_water_mark %}{{ pair[0] }};{% endfor %}',
        ctx(mark),
      ),
    ).toBe('posts;cursors;')
  })

  it('leaves the other context variables untouched', async () => {
    const out = await renderPromptBody(
      '{{ creator_name }} | {{ target_url }} | {{ cadence }} | {{ cross_references }} | {{ cross_source_n }}',
      ctx({ posts: '2026-12-21' }),
    )
    expect(out).toBe('Example Creator | https://example.com/feed | every 6 hours | 3 | 3')
    // A variable the context doesn't carry still renders as empty text.
    expect(await renderPromptBody('[{{ not_in_context }}]', ctx('x'))).toBe('[]')
  })
})
