# Architecture decision records

Each ADR records one decision and why it matters. Give separate records to choices you can reverse on their own, even when they come from the same discussion.

## Index

## Maintaining the records

1. Copy the [ADR template](./TEMPLATE.md) to `NNNN-short-name.md` using the next unused number.
2. Fill in the record and add a link above with the same number and title. Merging the change
   accepts the record.
3. Edit details in place when they change. If the choice reverses, write a new record that stands on
   its own. Move the old entry to Retired and remove its file. Record the last commit that still
   contains it. To read a retired ADR, run `git show <commit>:docs/adr/<file>`.

## Retired

| ADR | Title | Replaced by | Last commit |
| --- | ----- | ----------- | ----------- |
