@admin-edit
Feature: Editing a survey from its status
  As a survey admin
  I want to change a survey's details, surveyors and boundary after setting it up
  So that the survey stays accurate when plans change

  Scenario: Admin renames the survey
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the admin opens the app on a different phone
    And the admin reopens the survey with their admin code
    When the admin renames the survey to "Dawn count"
    Then the survey status shows the survey "Dawn count - SW1A 1AA"
    And the survey is renamed to "Dawn count" in Firebase

  Scenario: Admin adds, renames and removes surveyors
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the admin opens the app on a different phone
    And the admin reopens the survey with their admin code
    When the admin adds the surveyors "Bob" and "Cara"
    Then the survey status lists the surveyors in order: "Lead Surveyor: Alice", "Bob", "Cara"
    And the surveyors in Firebase are "Alice", "Bob", "Cara"
    When the admin renames surveyor "Bob" to "Ben" and removes "Cara"
    Then the survey status lists the surveyors in order: "Lead Surveyor: Alice", "Ben"
    And the survey status does not list "Cara"
    And the surveyors in Firebase are "Alice", "Ben"

  Scenario: Admin replaces the red line boundary
    Given an admin has set up the survey "Boundary walk" in "SW1A 1AA" with a red line boundary and lead surveyor "Alice" pinned on it
    And the admin has returned to the welcome screen
    And the admin opens the app on a different phone
    And the admin reopens the survey with their admin code
    When the admin replaces the red line boundary from the photo library
    Then the new red line boundary is saved in Firebase
