import { test } from "node:test";
import assert from "node:assert/strict";

import { loadModule } from "./helpers.mjs";

/**
 * docs/portal.md §7's prohibitions on listing content, run against the shipped
 * screening function.
 */
const { findProhibitedContent, listingSchema, replySchema } = await loadModule(
  new URL("../src/lib/exchange/schema.ts", import.meta.url),
);

const flagged = (text) => findProhibitedContent(text) !== null;

test("an email address in a listing is caught", () => {
  assert.ok(flagged("Saxon 7/6, email me at jane.doe@example.com"));
});

test("a telephone number is caught in the formats people write", () => {
  assert.ok(flagged("Call 555-123-4567 about the microscope"));
  assert.ok(flagged("(555) 123 4567"));
  assert.ok(flagged("+1 555 123 4567"));
});

test("a messaging link is caught", () => {
  assert.ok(flagged("find me at t.me/somebody"));
  assert.ok(flagged("https://wa.me/15551234567"));
});

test("an invitation to go off-platform is caught", () => {
  assert.ok(flagged("Text me if interested"));
  assert.ok(flagged("DM me for details"));
});

test("an ordinary listing is not caught", () => {
  assert.ok(
    !flagged(
      "Saxon Math 7/6, second edition, good condition. Cover is scuffed but the binding is sound. Happy to meet somewhere central.",
    ),
  );
  assert.ok(!flagged("Latina Christiana I with the teacher manual, barely used."));
});

test("a price or an edition number is not mistaken for a telephone number", () => {
  assert.ok(!flagged("Asking $25 for the set, 3rd edition, published 2019."));
  assert.ok(!flagged("Grades 4-6, ISBN not to hand."));
});

const LISTING = {
  category: "materials",
  posted_as: "parent",
  title: "Saxon Math 7/6",
  body: "Second edition, good condition, binding is sound.",
  state_code: "TX",
  region: "Austin",
  attested: "on",
};

test("lookalike and invisible characters do not evade the contact and crypto checks", () => {
  assert.ok(flagged("write to jane.doe@exаmple.com")); // Cyrillic a
  assert.ok(flagged("jane\u200b.doe@example.com")); // zero-width space
  assert.ok(flagged("jane.doe＠example.com")); // fullwidth at sign
  assert.ok(flagged("Call ５５５-１２３-４５６７")); // fullwidth digits
  assert.ok(flagged("t\u202e.me/somebody")); // bidi override
  assert.ok(flagged("pay with bіtcoin")); // Cyrillic i
  assert.ok(flagged("12 Oak Strееt")); // Cyrillic e
  assert.ok(flagged("𝗧𝗲𝘅𝘁 me if interested")); // styled letters
});

test("text that only looks unusual is not refused", () => {
  assert.ok(!flagged("Latina Christiana I, café edition, über good condition."));
});

test("private tutoring, childcare, transport, and supervision are refused", () => {
  for (const text of [
    "Private tutoring in algebra, $30 an hour",
    "Experienced babysitter available weekdays",
    "I offer childcare during co-op days",
    "Carpool to the museum, rides available",
    "I can supervise your kids at the park",
    "One-on-one tutoring sessions",
  ]) {
    assert.match(findProhibitedContent(text) ?? "", /tutoring, childcare, transport/, text);
  }
});

test("materials and organization classes that mention tutoring or travel still pass", () => {
  assert.ok(!flagged("Saxon Math with the tutor video set, good condition."));
  assert.ok(!flagged("Nature class run by Oak Hollow Co-op, Tuesdays. Ages 8 to 12."));
  assert.ok(!flagged("Travel journal kit and a field guide to birds."));
});

test("children's names, ages, and grades are refused", () => {
  for (const text of [
    "My daughter Emma outgrew this",
    "my son, Jacob, used it for a year",
    "Used by my 7 year old",
    "Good for my 4th grader",
    "a 9-year-old son loved it",
    "My son is 8 and finished it",
    "my kids were in 5th grade when we used it",
  ]) {
    assert.match(findProhibitedContent(text) ?? "", /child/i, text);
  }
});

test("ordinary level and audience wording passes", () => {
  assert.ok(!flagged("Grades 4-6 math, my kids finished it and it is clean."));
  assert.ok(!flagged("Fits a 5th grade reading level. My daughter used it."));
  assert.ok(!flagged("Outgrown by my son, everything is in good shape."));
});

test("rosters and persistent names are refused", () => {
  assert.match(findProhibitedContent("Here is our list of the families") ?? "", /roster/);
  assert.match(findProhibitedContent("Co-op roster attached") ?? "", /roster/);
  assert.match(findProhibitedContent("Find me as @oakhollowmom") ?? "", /username/);
  assert.match(findProhibitedContent("my username is BookFairy") ?? "", /username/);
  assert.match(findProhibitedContent("See my other listings") ?? "", /username/);
});

test("child details are caught in lowercase, brackets, number words, and abbreviations", () => {
  for (const text of [
    "my daughter emma outgrew this",
    "my son (Jacob) used it",
    "my seven year old loved it",
    "my 7yo son read it twice",
    "my son is seven years old",
    "our eleven-year-old daughter",
    "my son, 7yo, finished it",
    "my sixth grader used this",
  ]) {
    assert.match(findProhibitedContent(text) ?? "", /child/i, text);
  }
});

// Rule: an age or ordinal grade is refused only when tied to "my"/"our" or to a
// child word; a name only right after "my"/"our" plus a child word.
test("curriculum text with a grade or age but no child tie passes", () => {
  for (const text of [
    "Saxon 7th grade math textbook, good condition",
    "Seventh grade science workbook set",
    "Ages 7 to 9 reading kit, seven volumes",
    "my son loved this and my daughter used it too",
    "my kids enjoy this series",
    "my child outgrew it, spine is sound",
  ]) {
    assert.ok(!flagged(text), text);
  }
});

test("ordinary words about aliases, known-as, posting, and lists are not refused", () => {
  for (const text of [
    "Also known as SOTW, Story of the World volume one",
    "Lesson plans with alias notation for algebra",
    "Math, aka Saxon 7/6, teacher manual",
    "Phonics, post as a group assignment",
    "Student list template printable",
  ]) {
    assert.ok(!flagged(text), text);
  }
});

test("handles and explicit message-me patterns are refused", () => {
  for (const text of ["follow @oakhollowmom", "Message me on Instagram", "find me as bookfairy", "my alias is Bob", "screen name: bob"]) {
    assert.match(findProhibitedContent(text) ?? "", /username|contact|message|off|platform/i, text);
  }
});

test("region is screened like the title and body", () => {
  for (const region of ["call 555-123-4567", "@oakhollowmom", "pay bitcoin", "my son Jacob", "find me as bob"]) {
    assert.ok(!listingSchema.safeParse({ ...LISTING, region }).success, region);
  }
  assert.ok(listingSchema.safeParse({ ...LISTING, region: "Austin metro" }).success);
});

test("the listing and reply schemas apply the screen to every text field", () => {
  assert.ok(listingSchema.safeParse(LISTING).success);
  assert.ok(!listingSchema.safeParse({ ...LISTING, title: "Babysitting available" }).success);
  assert.ok(!listingSchema.safeParse({ ...LISTING, body: "Call me\u200b at 555-123-4567" }).success);
  const reply = { listing_id: "11111111-1111-4111-8111-111111111111", thread_id: null };
  assert.ok(replySchema.safeParse({ ...reply, body: "Is it still available?" }).success);
  assert.ok(!replySchema.safeParse({ ...reply, body: "My son Jacob would love it" }).success);
  assert.ok(!replySchema.safeParse({ ...reply, body: "email jane@exаmple.com" }).success);
});
