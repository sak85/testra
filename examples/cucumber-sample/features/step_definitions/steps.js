import assert from "node:assert";
import { Given, Then, When } from "@cucumber/cucumber";

Given("the system is up", function () {
  assert.ok(true);
});

When("I do nothing", function () {
  assert.ok(true);
});

Then("everything is fine", function () {
  assert.ok(true);
});

When("I trigger a failure", function () {
  throw new Error("Intentional failure for reporter demo");
});

Then("this step should not run", function () {
  assert.fail("should have been skipped");
});
