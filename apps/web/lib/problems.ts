// Built-in interview problems. Statements, examples, and constraints are
// written for PairPrep; the underlying algorithm questions are classics.
// Text wrapped in `backticks` renders as inline code.

export type Difficulty = 'Easy' | 'Medium' | 'Hard'
export type Example = { input: string; output: string; explanation?: string }
export type Problem = {
  id: string
  title: string
  difficulty: Difficulty
  topics: string[]
  statement: string[]
  examples: Example[]
  constraints: string[]
  followUp?: string
}

export const problems: Problem[] = [
  {
    id: 'two-sum',
    title: 'Two Sum',
    difficulty: 'Easy',
    topics: ['Array', 'Hash Table'],
    statement: [
      'You are given an array of integers `nums` and an integer `target`. Return the indices of the two different elements whose values add up to `target`.',
      'Every input has exactly one valid pair, and the same element cannot be used twice. The two indices may be returned in any order.',
    ],
    examples: [
      { input: 'nums = [3, 8, 11, 4], target = 7', output: '[0, 3]', explanation: 'nums[0] + nums[3] = 3 + 4 = 7.' },
      { input: 'nums = [5, 5, 1], target = 10', output: '[0, 1]' },
      { input: 'nums = [-2, 9, 4, 6], target = 2', output: '[0, 2]' },
    ],
    constraints: ['2 ≤ nums.length ≤ 10⁴', '-10⁹ ≤ nums[i] ≤ 10⁹', '-10⁹ ≤ target ≤ 10⁹', 'Exactly one valid answer exists.'],
    followUp: 'Can you find the pair in better than O(n²) time?',
  },
  {
    id: 'valid-parentheses',
    title: 'Valid Parentheses',
    difficulty: 'Easy',
    topics: ['String', 'Stack'],
    statement: [
      'You are given a string `s` made only of the characters `(`, `)`, `[`, `]`, `{` and `}`. Decide whether the brackets are balanced.',
      'A string is balanced when every opening bracket is closed by a bracket of the same type, brackets close in the reverse order they were opened, and every closing bracket has a matching opening bracket.',
    ],
    examples: [
      { input: 's = "([]{})"', output: 'true' },
      { input: 's = "(]"', output: 'false' },
      { input: 's = "{[}]"', output: 'false', explanation: 'The square and curly brackets overlap instead of nesting.' },
    ],
    constraints: ['1 ≤ s.length ≤ 10⁴', 's contains only the characters ()[]{}'],
  },
  {
    id: 'merge-two-sorted-lists',
    title: 'Merge Two Sorted Lists',
    difficulty: 'Easy',
    topics: ['Linked List', 'Recursion'],
    statement: [
      'You are given the heads of two singly linked lists, `list1` and `list2`, each sorted in non-decreasing order.',
      'Merge them into one sorted list by relinking the existing nodes, and return the head of the merged list.',
    ],
    examples: [
      { input: 'list1 = [1, 4, 7], list2 = [2, 3, 9]', output: '[1, 2, 3, 4, 7, 9]' },
      { input: 'list1 = [], list2 = [0, 5]', output: '[0, 5]' },
      { input: 'list1 = [], list2 = []', output: '[]' },
    ],
    constraints: ['Each list has between 0 and 50 nodes.', '-100 ≤ Node.val ≤ 100', 'Both lists are sorted in non-decreasing order.'],
  },
  {
    id: 'contains-duplicate',
    title: 'Contains Duplicate',
    difficulty: 'Easy',
    topics: ['Array', 'Hash Table', 'Sorting'],
    statement: [
      'Given an integer array `nums`, return `true` if any value appears at least twice, and `false` if every value is distinct.',
    ],
    examples: [
      { input: 'nums = [4, 1, 7, 1]', output: 'true', explanation: 'The value 1 appears at indices 1 and 3.' },
      { input: 'nums = [2, 3, 5, 8]', output: 'false' },
      { input: 'nums = [9, 9, 9]', output: 'true' },
    ],
    constraints: ['1 ≤ nums.length ≤ 10⁵', '-10⁹ ≤ nums[i] ≤ 10⁹'],
  },
  {
    id: 'valid-anagram',
    title: 'Valid Anagram',
    difficulty: 'Easy',
    topics: ['String', 'Hash Table', 'Sorting'],
    statement: [
      'Given two strings `s` and `t`, return `true` if `t` can be formed by rearranging all the letters of `s`, using each letter exactly once. Otherwise return `false`.',
    ],
    examples: [
      { input: 's = "listen", t = "silent"', output: 'true' },
      { input: 's = "apple", t = "paper"', output: 'false' },
      { input: 's = "aab", t = "abb"', output: 'false', explanation: 'The letters match, but their counts differ.' },
    ],
    constraints: ['1 ≤ s.length, t.length ≤ 5 × 10⁴', 's and t contain only lowercase English letters.'],
    followUp: 'How would your solution change if the strings could contain any Unicode characters?',
  },
  {
    id: 'binary-search',
    title: 'Binary Search',
    difficulty: 'Easy',
    topics: ['Array', 'Binary Search'],
    statement: [
      'You are given an array of distinct integers `nums` sorted in ascending order, and an integer `target`. Return the index of `target` in `nums`, or `-1` if it is not present.',
      'Your solution must run in O(log n) time.',
    ],
    examples: [
      { input: 'nums = [-4, 0, 3, 8, 12, 20], target = 8', output: '3' },
      { input: 'nums = [-4, 0, 3, 8, 12, 20], target = 5', output: '-1' },
    ],
    constraints: ['1 ≤ nums.length ≤ 10⁴', '-10⁴ < nums[i], target < 10⁴', 'All values in nums are distinct.', 'nums is sorted in ascending order.'],
  },
  {
    id: 'best-time-to-buy-and-sell-stock',
    title: 'Best Time to Buy and Sell Stock',
    difficulty: 'Easy',
    topics: ['Array', 'Greedy'],
    statement: [
      'You are given an array `prices`, where `prices[i]` is the price of a stock on day `i`.',
      'Choose one day to buy a single share and a later day to sell it. Return the largest profit you can make, or `0` if no transaction makes a profit.',
    ],
    examples: [
      { input: 'prices = [8, 2, 6, 1, 5, 9]', output: '8', explanation: 'Buy on day 3 at price 1 and sell on day 5 at price 9.' },
      { input: 'prices = [9, 7, 4, 1]', output: '0', explanation: 'Prices only fall, so the best choice is not to trade.' },
    ],
    constraints: ['1 ≤ prices.length ≤ 10⁵', '0 ≤ prices[i] ≤ 10⁴'],
  },
  {
    id: 'maximum-subarray',
    title: 'Maximum Subarray',
    difficulty: 'Medium',
    topics: ['Array', 'Dynamic Programming', 'Divide and Conquer'],
    statement: [
      'Given an integer array `nums`, find the non-empty contiguous subarray with the largest sum and return that sum.',
    ],
    examples: [
      { input: 'nums = [-2, 3, -1, 4, -5, 2]', output: '6', explanation: 'The subarray [3, -1, 4] has the largest sum.' },
      { input: 'nums = [7]', output: '7' },
      { input: 'nums = [-5, -2, -9]', output: '-2' },
    ],
    constraints: ['1 ≤ nums.length ≤ 10⁵', '-10⁴ ≤ nums[i] ≤ 10⁴'],
    followUp: 'After a linear-time solution, try a divide-and-conquer approach.',
  },
  {
    id: 'climbing-stairs',
    title: 'Climbing Stairs',
    difficulty: 'Easy',
    topics: ['Dynamic Programming', 'Math'],
    statement: [
      'A staircase has `n` steps. Each move climbs either 1 or 2 steps. Return the number of distinct move sequences that reach the top.',
    ],
    examples: [
      { input: 'n = 2', output: '2', explanation: '1 + 1 or 2.' },
      { input: 'n = 4', output: '5', explanation: '1+1+1+1, 1+1+2, 1+2+1, 2+1+1, and 2+2.' },
    ],
    constraints: ['1 ≤ n ≤ 45'],
  },
  {
    id: 'reverse-linked-list',
    title: 'Reverse Linked List',
    difficulty: 'Easy',
    topics: ['Linked List', 'Recursion'],
    statement: ['Given the `head` of a singly linked list, reverse the list and return the new head.'],
    examples: [
      { input: 'head = [1, 2, 3, 4]', output: '[4, 3, 2, 1]' },
      { input: 'head = [7, 9]', output: '[9, 7]' },
      { input: 'head = []', output: '[]' },
    ],
    constraints: ['The list has between 0 and 5,000 nodes.', '-5,000 ≤ Node.val ≤ 5,000'],
    followUp: 'Can you write both an iterative and a recursive solution?',
  },
  {
    id: 'longest-substring-without-repeating-characters',
    title: 'Longest Substring Without Repeating Characters',
    difficulty: 'Medium',
    topics: ['String', 'Hash Table', 'Sliding Window'],
    statement: ['Given a string `s`, return the length of its longest substring in which no character repeats.'],
    examples: [
      { input: 's = "abcabd"', output: '4', explanation: 'The longest such substring is "cabd".' },
      { input: 's = "zzzz"', output: '1' },
      { input: 's = "dvdf"', output: '3', explanation: 'The answer is "vdf". A substring must be contiguous.' },
    ],
    constraints: ['0 ≤ s.length ≤ 5 × 10⁴', 's may contain letters, digits, symbols, and spaces.'],
  },
  {
    id: 'product-of-array-except-self',
    title: 'Product of Array Except Self',
    difficulty: 'Medium',
    topics: ['Array', 'Prefix Sum'],
    statement: [
      'Given an integer array `nums`, return an array `answer` where `answer[i]` is the product of every element of `nums` except `nums[i]`.',
      'Solve it in O(n) time without using division. Every product fits in a 32-bit signed integer.',
    ],
    examples: [
      { input: 'nums = [2, 3, 4, 5]', output: '[60, 40, 30, 24]' },
      { input: 'nums = [-1, 2, 0, 3]', output: '[0, 0, -6, 0]' },
    ],
    constraints: ['2 ≤ nums.length ≤ 10⁵', '-30 ≤ nums[i] ≤ 30'],
    followUp: 'Can you use only O(1) extra space, not counting the output array?',
  },
  {
    id: 'group-anagrams',
    title: 'Group Anagrams',
    difficulty: 'Medium',
    topics: ['Array', 'Hash Table', 'String'],
    statement: [
      'Given an array of strings `strs`, group the words that are anagrams of each other. Return the groups in any order, with the words in each group in any order.',
    ],
    examples: [
      { input: 'strs = ["tea", "ate", "bat", "eat", "tab", "nat"]', output: '[["tea", "ate", "eat"], ["bat", "tab"], ["nat"]]' },
      { input: 'strs = [""]', output: '[[""]]' },
    ],
    constraints: ['1 ≤ strs.length ≤ 10⁴', '0 ≤ strs[i].length ≤ 100', 'strs[i] contains only lowercase English letters.'],
  },
  {
    id: 'merge-intervals',
    title: 'Merge Intervals',
    difficulty: 'Medium',
    topics: ['Array', 'Sorting'],
    statement: [
      'You are given an array `intervals`, where `intervals[i] = [start, end]`. Merge every set of overlapping intervals and return the resulting non-overlapping intervals, which together cover exactly the same ranges.',
      'Intervals that touch, such as [1, 3] and [3, 5], count as overlapping.',
    ],
    examples: [
      { input: 'intervals = [[1, 4], [2, 6], [9, 12], [11, 13]]', output: '[[1, 6], [9, 13]]' },
      { input: 'intervals = [[1, 3], [3, 5]]', output: '[[1, 5]]' },
    ],
    constraints: ['1 ≤ intervals.length ≤ 10⁴', '0 ≤ start ≤ end ≤ 10⁴'],
  },
  {
    id: 'number-of-islands',
    title: 'Number of Islands',
    difficulty: 'Medium',
    topics: ['Matrix', 'Depth-First Search', 'Breadth-First Search', 'Union Find'],
    statement: [
      'You are given an `m × n` grid where `"1"` marks land and `"0"` marks water. An island is a group of land cells connected horizontally or vertically, surrounded by water or the edge of the grid.',
      'Return the number of islands.',
    ],
    examples: [
      {
        input: 'grid = [\n  ["1","1","0","0"],\n  ["1","0","0","1"],\n  ["0","0","1","1"],\n  ["0","0","0","0"]\n]',
        output: '2',
      },
      { input: 'grid = [["0","0"],["0","0"]]', output: '0' },
    ],
    constraints: ['1 ≤ m, n ≤ 300', 'grid[i][j] is "0" or "1".'],
  },
  {
    id: 'trapping-rain-water',
    title: 'Trapping Rain Water',
    difficulty: 'Hard',
    topics: ['Array', 'Two Pointers', 'Stack', 'Dynamic Programming'],
    statement: [
      'You are given `n` non-negative integers `height`, describing bars of width 1 standing side by side. Return how many units of water the bars hold after it rains.',
    ],
    examples: [
      { input: 'height = [3, 0, 2, 0, 4]', output: '7', explanation: 'The gaps hold 3, 1, and 3 units of water.' },
      { input: 'height = [2, 0, 2]', output: '2' },
    ],
    constraints: ['1 ≤ height.length ≤ 2 × 10⁴', '0 ≤ height[i] ≤ 10⁵'],
  },
]

const byId = new Map(problems.map(problem => [problem.id, problem]))

export function findProblem(id: string | null | undefined): Problem | undefined {
  return id ? byId.get(id) : undefined
}

/** The problem as plain text, for the room record and the shared editor. */
export function problemText(problem: Problem): string {
  const parts = [problem.statement.join('\n\n')]
  problem.examples.forEach((example, index) => {
    const lines = [`Example ${index + 1}:`, `Input: ${example.input}`, `Output: ${example.output}`]
    if (example.explanation) lines.push(`Explanation: ${example.explanation}`)
    parts.push(lines.join('\n'))
  })
  parts.push(['Constraints:', ...problem.constraints.map(item => `- ${item}`)].join('\n'))
  if (problem.followUp) parts.push(`Follow-up: ${problem.followUp}`)
  return parts.join('\n\n').replaceAll('`', '')
}
