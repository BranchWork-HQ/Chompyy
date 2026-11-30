# Broken links fixture

The checker must flag exactly two links here: line 5 (missing file) and line 7 (missing anchor).

A bad file link: [gone](./no-such-file.md).

A bad anchor: [nope](other.md#no-such-heading).

These are fine: [other](other.md), [a heading](other.md#a-real-heading), [here](#broken-links-fixture),
[web](https://example.com/missing), [mail](mailto:someone@example.com), `[code](missing.md)`.

```md
[inside a fence](missing-too.md)
```
