Feature: Sample feature for Testra

  @smoke
  Scenario: Passing scenario
    Given the system is up
    When I do nothing
    Then everything is fine

  @regression
  Scenario: Failing scenario
    Given the system is up
    When I trigger a failure
    Then this step should not run
