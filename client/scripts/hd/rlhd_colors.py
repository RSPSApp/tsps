"""Compile RLHD's ordered alpha/HSL selectors into OR-of-AND comparisons."""

import re

fields = ("a", "h", "s", "l", "ahsl", "hsl")
operators = ("==", "!=", "<", "<=", ">", ">=")
comparison_pattern = r"(a|h|s|l|ahsl|hsl)\s*(==|!=|<=|>=|<|>)\s*(-?\d+)"
comparison = re.compile(comparison_pattern)
token_pattern = re.compile(r"\s*(&&|\|\||[()]|" + comparison_pattern + ")")


def alternatives(colors):
    if colors is None or colors is False:
        return []
    if colors is True:
        return [[]]
    if isinstance(colors, list):
        return [branch for color in colors for branch in alternatives(color)]
    if isinstance(colors, int):
        return [[[fields.index("hsl"), operators.index("=="), colors]]]

    source = colors.strip()
    tokens = []
    offset = 0
    while offset < len(source):
        match = token_pattern.match(source, offset)
        if not match:
            raise ValueError(f"Unsupported RLHD color predicate: {colors}")
        tokens.append(match[1])
        offset = match.end()

    index = 0

    def take(token):
        nonlocal index
        if index < len(tokens) and tokens[index] == token:
            index += 1
            return True
        return False

    def atom():
        nonlocal index
        if take("("):
            result = disjunction()
            if take(")"):
                return result
        elif index < len(tokens) and (match := comparison.fullmatch(tokens[index])):
            index += 1
            field, operator, value = match.groups()
            return [[[fields.index(field), operators.index(operator), int(value)]]]
        raise ValueError(f"Malformed RLHD color predicate: {colors}")

    def conjunction():
        result = atom()
        while take("&&"):
            right = atom()
            result = [left + branch for left in result for branch in right]
        return result

    def disjunction():
        result = conjunction()
        while take("||"):
            result.extend(conjunction())
        return result

    result = disjunction()
    if index != len(tokens):
        raise ValueError(f"Malformed RLHD color predicate: {colors}")
    return result
