'use strict';

// LaTeX style choices for text the AI writes into a paper: how display and
// inline math, multi-line math, equation references, bold symbols, equation
// labels and conditional bars are written.
//
// Each item has a value per project. A project gets a copy of the defaults
// (AI Settings) the first time it is opened, and can be changed or reset to
// the defaults from the chat panel. 'follow' means "as the document does":
// the form the project's files use most is detected and used.
//
// The chosen forms reach the model in two ways:
//   - rules(): one short line per item, added to the system prompt (stable
//     text, so it stays in the prompt cache);
//   - violations(): a check of each proposed edit. Text the edit adds in a
//     form other than the chosen one is refused with a message saying which
//     form to use, so the model fixes it at once. Forms already in the
//     original text are not counted.

const FOLLOW = 'follow';

// Patterns counted in the document (detect) and in edits (violations).
const P = {
  equation: /\\begin\{equation\}/g,
  equationStar: /\\begin\{equation\*\}/g,
  brackets: /\\\[/g,
  dollars: /\$\$/g,
  tag: /\\tag\*?\{/g,
  align: /\\begin\{align\*?\}/g,
  split: /\\begin\{split\}/g,
  gather: /\\begin\{gather\*?\}/g,
  eqnarray: /\\begin\{eqnarray\*?\}/g,
  inlineParen: /\\\(/g,
  // $…$ (one count per formula): neither escaped (\$) nor part of $$.
  inlineDollar: /(?<![\\$])\$(?!\$)(?:[^$\\]|\\.)+?(?<![\\$])\$(?!\$)/g,
  eqrefBare: /(?<!(?:Eq|Eqs|Equation|Equations)\.?~?\s?)\\eqref\{/g,
  eqrefEq: /(?:Eq|Eqs|Equation|Equations)\.?~\s?\\eqref\{/g,
  cref: /\\[cC]ref\{(?:eq|eqn):/g,
  mathbf: /\\mathbf\{/g,
  bm: /\\bm\{/g,
  boldsymbol: /\\boldsymbol\{/g,
  labelEq: /\\label\{eq:/g,
  labelEqn: /\\label\{eqn:/g,
  condMid: /\\mid\b/g,
  // p(x | y), q_\theta(z|x), P(A|B): a bar inside the parentheses of a density.
  condBar: /\b[pqPQ](?:_\{?[^(){}]*\}?)?\((?:[^()|;]|\([^()]*\))*\|(?!\|)/g,
  condSemi: /\b[pqPQ](?:_\{?[^(){}]*\}?)?\((?:[^()|;]|\([^()]*\))*;/g,
};

const count = (re, text) => (String(text || '').match(re) || []).length;

// choices: id, label (UI), example (UI), rule (prompt), detect (pattern names
// counted for "follow"), uses (forms it writes; default: detect), forbid
// (pattern names refused in new text).
const ITEMS = [
  {
    id: 'displayNumbered',
    label: 'Numbered display math',
    choices: [
      { id: 'equation', label: 'equation', example: '\\begin{equation} … \\label{eq:x} \\end{equation}',
        rule: 'Numbered display math: \\begin{equation}…\\end{equation}.', detect: ['equation'] },
      { id: 'bracketsTag', label: '\\[ \\] with \\tag', example: '\\[ … \\tag{1} \\]',
        rule: 'Numbered display math: \\[ … \\tag{…} \\], not an equation environment.', detect: ['tag'], uses: ['brackets', 'tag'], forbid: ['equation'] },
    ],
  },
  {
    id: 'displayUnnumbered',
    label: 'Unnumbered display math',
    choices: [
      { id: 'equationStar', label: 'equation*', example: '\\begin{equation*} … \\end{equation*}',
        rule: 'Unnumbered display math: \\begin{equation*}…\\end{equation*}; never $$…$$ or \\[…\\].', detect: ['equationStar'], forbid: ['dollars', 'brackets'] },
      { id: 'brackets', label: '\\[ \\]', example: '\\[ … \\]',
        rule: 'Unnumbered display math: \\[…\\]; never $$…$$ or equation*.', detect: ['brackets'], forbid: ['dollars', 'equationStar'] },
      { id: 'dollars', label: '$$ $$', example: '$$ … $$',
        rule: 'Unnumbered display math: $$…$$; never \\[…\\] or equation*.', detect: ['dollars'], forbid: ['brackets', 'equationStar'] },
    ],
  },
  {
    id: 'multiline',
    label: 'Multi-line math',
    choices: [
      { id: 'align', label: 'align', example: '\\begin{align} a &= b \\\\ c &= d \\end{align}',
        rule: 'Multi-line math: align (align* when unnumbered); never eqnarray or gather.', detect: ['align'], forbid: ['gather', 'eqnarray'] },
      { id: 'split', label: 'equation + split', example: '\\begin{equation}\\begin{split} a &= b \\\\ &= c \\end{split}\\end{equation}',
        rule: 'Multi-line math: split inside equation (one number for the block); never align, gather or eqnarray.', detect: ['split'], uses: ['split', 'equation'], forbid: ['align', 'gather', 'eqnarray'] },
      { id: 'gather', label: 'gather', example: '\\begin{gather} a = b \\\\ c = d \\end{gather}',
        rule: 'Multi-line math: gather (gather* when unnumbered); never eqnarray or align.', detect: ['gather'], forbid: ['align', 'eqnarray'] },
    ],
  },
  {
    id: 'inline',
    label: 'Inline math',
    choices: [
      { id: 'dollar', label: '$ $', example: 'the loss $\\mathcal{L}$', rule: 'Inline math: $…$; never \\(…\\).', detect: ['inlineDollar'], forbid: ['inlineParen'] },
      { id: 'paren', label: '\\( \\)', example: 'the loss \\(\\mathcal{L}\\)', rule: 'Inline math: \\(…\\); never $…$.', detect: ['inlineParen'], forbid: ['inlineDollar'] },
    ],
  },
  {
    id: 'eqref',
    label: 'Equation references',
    choices: [
      { id: 'eqref', label: '\\eqref', example: 'as in \\eqref{eq:loss}', rule: 'Equation references: bare \\eqref{…} ("as in \\eqref{eq:loss}"); not "Eq.~\\eqref" and not \\cref.', detect: ['eqrefBare'], forbid: ['eqrefEq', 'cref'] },
      { id: 'eqEqref', label: 'Eq.~\\eqref', example: 'Eq.~\\eqref{eq:loss}', rule: 'Equation references: Eq.~\\eqref{…} (Equation~\\eqref at the start of a sentence); not a bare \\eqref and not \\cref.', detect: ['eqrefEq'], forbid: ['eqrefBare', 'cref'] },
      { id: 'cref', label: '\\cref', example: '\\cref{eq:loss}', rule: 'Equation references: \\cref{…} (\\Cref at the start of a sentence); never \\eqref.', detect: ['cref'], forbid: ['eqrefBare', 'eqrefEq'] },
    ],
  },
  {
    id: 'bold',
    label: 'Bold vectors and matrices',
    choices: [
      { id: 'mathbf', label: '\\mathbf', example: '\\mathbf{x}', rule: 'Bold vectors and matrices: \\mathbf{…}; never \\bm or \\boldsymbol.', detect: ['mathbf'], forbid: ['bm', 'boldsymbol'] },
      { id: 'bm', label: '\\bm', example: '\\bm{x}', rule: 'Bold vectors and matrices: \\bm{…}; never \\mathbf or \\boldsymbol.', detect: ['bm'], forbid: ['mathbf', 'boldsymbol'] },
      { id: 'boldsymbol', label: '\\boldsymbol', example: '\\boldsymbol{x}', rule: 'Bold vectors and matrices: \\boldsymbol{…}; never \\mathbf or \\bm.', detect: ['boldsymbol'], forbid: ['mathbf', 'bm'] },
    ],
  },
  {
    id: 'labelPrefix',
    label: 'Equation label prefix',
    choices: [
      { id: 'eq', label: 'eq:', example: '\\label{eq:loss}', rule: 'Equation labels start with "eq:" (\\label{eq:loss}).', detect: ['labelEq'], forbid: ['labelEqn'] },
      { id: 'eqn', label: 'eqn:', example: '\\label{eqn:loss}', rule: 'Equation labels start with "eqn:" (\\label{eqn:loss}).', detect: ['labelEqn'], forbid: ['labelEq'] },
      { id: 'none', label: 'no prefix', example: '\\label{loss}', rule: 'Equation labels have no prefix (\\label{loss}).' },
    ],
  },
  {
    id: 'labelNew',
    label: 'Labels on new equations',
    noFollow: true, // nothing to detect: a document does not show the habit
    choices: [
      { id: 'always', label: 'always', example: 'every new numbered equation gets \\label{…}', rule: 'Give every new numbered equation a \\label.' },
      { id: 'referenced', label: 'only when referenced', example: '\\label only if the text refers to it', rule: 'Add a \\label to a new equation only when the text refers to it.' },
    ],
  },
  {
    id: 'conditional',
    label: 'Conditional probability',
    choices: [
      { id: 'bar', label: '|', example: 'p(x | y)', rule: 'Conditioning in probabilities: a plain bar, p(x | y); not \\mid.', detect: ['condBar'], forbid: ['condMid'] },
      { id: 'mid', label: '\\mid', example: 'p(x \\mid y)', rule: 'Conditioning in probabilities: \\mid, p(x \\mid y); never a plain | inside p(…).', detect: ['condMid'], forbid: ['condBar'] },
      { id: 'semicolon', label: ';', example: 'p(x ; y)', rule: 'Conditioning in probabilities: a semicolon, p(x ; y); never | or \\mid.', detect: ['condSemi'], forbid: ['condBar', 'condMid'] },
    ],
  },
];


// A full value set: every item present, unknown values replaced by follow.
function clean(values) {
  const v = values && typeof values === 'object' ? values : {};
  const out = {};
  for (const it of ITEMS) {
    const want = String(v[it.id] || '');
    const def = it.noFollow ? it.choices[0].id : FOLLOW;
    out[it.id] = (want === FOLLOW && !it.noFollow) || it.choices.some((c) => c.id === want) ? want : def;
  }
  return out;
}

const DEFAULTS = clean({});

// For each item set to follow: the choice the text uses most, or null when the
// text uses none of its forms.
function detect(text) {
  const out = {};
  for (const it of ITEMS) {
    if (it.noFollow) continue;
    let best = null;
    let total = 0;
    for (const c of it.choices) {
      const n = (c.detect || []).reduce((a, k) => a + count(P[k], text), 0);
      total += n;
      if (n > 0 && (!best || n > best.n)) best = { id: c.id, n };
    }
    out[it.id] = best ? best.id : null;
  }
  return out;
}

// The choices in force: values with follow replaced by what the document uses.
// `text` is the project's text (all files joined); detection runs only when
// some item follows the document.
function resolve(values, text) {
  const v = clean(values);
  const needs = ITEMS.some((it) => v[it.id] === FOLLOW);
  const found = needs ? detect(text) : {};
  const out = {};
  for (const it of ITEMS) {
    const id = v[it.id] === FOLLOW ? found[it.id] : v[it.id];
    const c = id && it.choices.find((x) => x.id === id);
    if (c) out[it.id] = { choice: c, detected: v[it.id] === FOLLOW };
  }
  return out;
}

// Prompt lines for the choices in force; '' when there are none.
function rules(resolved) {
  const lines = Object.values(resolved).map((r) => `- ${r.choice.rule}${r.detected ? ' (as the document does)' : ''}`);
  if (!lines.length) return '';
  return `LaTeX style for math in text you write into the paper (these take precedence over other writing rules; leave existing text in other forms as it is unless asked):\n${lines.join('\n')}`;
}

// Forms the edit adds that the choices in force refuse. `before` is the text
// being replaced, `after` its replacement. Returns [] or messages.
function violations(resolved, before, after) {
  const out = [];
  // A form that another item's choice writes is not refused (e.g. \[ is the
  // numbered form when that is "\[ \] with \tag").
  const allowed = new Set(Object.values(resolved).flatMap((r) => r.choice.uses || r.choice.detect || []));
  for (const r of Object.values(resolved)) {
    for (const k of r.choice.forbid || []) {
      if (allowed.has(k)) continue;
      const added = count(P[k], after) - count(P[k], before);
      if (added > 0) out.push(r.choice.rule);
    }
  }
  return Array.from(new Set(out));
}

// Does a request involve math, so that the rules are worth sending (Ctrl+K)?
const MATH_HINT = /\$|\\\[|\\\(|\\begin\{(equation|align|gather|split|multline|eqnarray)|\\(eq|c|C)ref|\\label\{eq|\\(mathbf|bm|boldsymbol|frac|sum|mid)\b|\b(equation|formula|math|eq\.)|수식|식\b|방정식/i;
const involvesMath = (...texts) => texts.some((t) => MATH_HINT.test(String(t || '')));

// What the UI shows: items with their choices.
const describe = () => ITEMS.map((it) => ({
  id: it.id, label: it.label, follow: !it.noFollow,
  choices: it.choices.map((c) => ({ id: c.id, label: c.label, example: c.example })),
}));

module.exports = { FOLLOW, ITEMS, DEFAULTS, clean, detect, resolve, rules, violations, involvesMath, describe };
