# U.S. English editorial standard

Use **U.S. English (en-US)** for all original repository prose, documentation, UI strings, customer-facing descriptions, release notes, comments, tests, and AI-generated copy. Consistently write color, behavior, optimize, analyze, organization, authorization, license, center, gray, canceled, and modeled. In Formula 1 material, use tire and tires.

Keep writing clear and natural; review assistant-generated copy before committing it. This applies to changes in code comments, Markdown, HTML, product messaging, emails, README files, and issue/PR descriptions.

**Safety and compatibility:** Preserve exact external API names, published schema fields, data identifiers, third-party package names, quotations, filenames, legal notices, trademarks, licensed material, and proper names when spelling changes would break behavior or distort a source. Change a public identifier only with an explicit compatibility migration and tests. Do not blindly rewrite entire codebases.

## Plain-language rule for UI text and docs

This is a standing rule for every user-facing string, every Markdown file, and every PR description in this repository, whoever or whatever wrote it. Write the way a parent or a new engineer would say it out loud.

- Use short sentences, concrete nouns, and the active voice. One idea per sentence. Define a term once and keep using it.
- Do not use em dashes or en dashes to set off an aside. Use a period or a comma. Hyphens inside compound words are fine.
- Say what a thing is. Avoid "not X, but Y" and "it isn't X; it's Y" framings unless the reader really holds the wrong idea.
- Skip filler openers ("It's worth noting", "Importantly"), inflated words (robust, seamless, leverage, comprehensive), and lists of three added for rhythm.
- Claims must match shipped behavior. Do not describe a feature that does not exist yet as if it did.
- Quotations, filenames, identifiers, and legal text stay exactly as they are.

Existing text is rewritten when a change touches it, not in a bulk edit. Before committing, reread the changed text and search the diff for dashes (`git diff | grep -n "—"`).

