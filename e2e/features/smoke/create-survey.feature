Feature: Admin creates a survey
  As a survey admin
  I want to set up a survey with its schedule and lead surveyor
  So that I can share a code that lets my team join it

  Scenario: Admin sets up a scheduled survey and gets the codes to share
    Given the app is open on the welcome screen
    When the admin starts a new survey
    And enters the survey name "Dusk count" and postcode "SW1A 1AA"
    And schedules the survey a year from today, starting at "20:00" with sunset at "20:30" and ending at "23:00"
    And continues past the survey details
    Then an admin code is shown to keep safe
    And the admin is warned what the admin code gives access to
    When the admin continues past the admin code
    And skips the red line boundary upload
    And names the lead surveyor "Alice"
    Then the survey details are shown for review
    When the admin completes the survey setup
    Then a shareable surveyor code is displayed
    And the surveyor code differs from the admin code
    And the admin is told when the survey's data will be deleted
    And the survey is saved in the Firebase emulator
    And the saved survey has the same shape as a seeded one

  Scenario: Survey details are validated before continuing
    Given the app is open on the welcome screen
    When the admin starts a new survey
    And continues past the survey details
    Then the error "Survey name is required" is shown
    When the admin enters the survey name "Dusk count" and postcode "NOT A POSTCODE"
    And continues past the survey details
    Then the error "Enter a valid UK postcode, e.g. SW1A 1AA" is shown

  Scenario: Admin agrees to the terms before the first survey
    Given the app is open on the welcome screen
    When the admin starts a new survey
    And enters the survey name "Dusk count" and postcode "SW1A 1AA"
    And continues without agreeing to the terms
    Then the error "Agree to the terms to create a survey" is shown
    When the admin agrees to the terms
    And continues past the survey details
    Then an admin code is shown to keep safe

  @site-map
  Scenario: Admin marks the exact site as well as typing its postcode
    Given the app is open on the welcome screen
    When the admin starts a new survey
    And enters the survey name "Dusk count" and postcode "SW1A 1AA"
    And marks the site on the map
    Then the pin's postcode "SW1E 6LA" is offered, and "SW1A 1AA" is kept
    When continues past the survey details
    Then an admin code is shown to keep safe
    And the site pin is saved near "SW1A 1AA" in Firebase
