Feature: Capturing survey details
  As a survey admin
  I want to enter the core survey details
  So that surveyors know where and when to meet

  Scenario: Admin provides a name and postcode
    Given the create survey screen is open
    When the admin enters the survey name "Dusk count"
    And the admin enters the postcode "SW1A 1AA"
    And the admin continues
    Then the survey details are saved with name "Dusk count" and postcode "SW1A 1AA"
    And the admin is taken to save their admin code

  Scenario: Admin is blocked by a failing save
    Given the create survey screen is open
    And saving the survey will fail
    When the admin enters the survey name "Dusk count"
    And the admin continues
    Then the admin stays on the create survey screen

  Scenario: Admin cannot continue without a survey name
    Given the create survey screen is open
    When the admin enters the postcode "SW1A 1AA"
    And the admin continues
    Then nothing is saved and the admin stays on the create survey screen

  Scenario: Admin fills in the times for a dusk survey
    Given the create survey screen is open
    When the admin enters the survey name "Dusk count"
    And the admin enters the postcode "SW1A 1AA"
    And the admin picks a survey date
    And the admin chooses a dusk survey
    And the admin continues
    Then the survey is saved starting 15 minutes before sunset and ending 90 minutes after

  Scenario: Admin marks the site instead of typing its postcode
    Given the create survey screen is open
    And the postcode nearest the site is "BS1 6WS"
    When the admin enters the survey name "Dusk count"
    And the admin marks the site on the map
    Then the postcode is filled in as "BS1 6WS"
    When the admin continues
    Then the survey is saved with the site pin and postcode "BS1 6WS"
