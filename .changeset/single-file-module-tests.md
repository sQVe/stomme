---
'@sqve/stomme': patch
'@sqve/stomme-ts-imports': patch
---

Count a unit test beside a single-file module row as part of that module, so it may import the
module it tests. If several file stems match the test file name, use the longest one.
