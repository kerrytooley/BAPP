@resume
Feature: Leaving and returning to a survey
  As a surveyor
  I want to leave the app and come back to my survey
  So that I pick up where I left off

  Background:
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone

  Scenario: Surveyor returns part-way through setup
    Given the lead surveyor "Alice" has joined and entered the start weather
    When the surveyor returns home
    And the surveyor re-enters the survey
    Then the surveyor picks up at the front view photo

  Scenario: Surveyor is reminded of the setup they skipped
    Given the lead surveyor "Alice" has finished setup without the photos or equipment details
    When the surveyor returns home
    And the surveyor re-enters the survey
    Then the surveyor is told their setup is incomplete:
      | Start weather conditions |
      | Front view photo         |
      | Equipment photo          |
      | Equipment details        |
    When the surveyor goes back to the survey
    Then the surveyor is back on the survey screen

  # Completing every step needs the photos, which come from the iOS photo library.
  @ios-only
  Scenario: Surveyor with a complete setup goes straight back to the survey
    Given the lead surveyor "Alice" has completed every setup step
    When the surveyor returns home
    And the surveyor re-enters the survey
    Then the surveyor is back on the survey screen

  Scenario: Surveyor returns after the survey has ended
    Given the lead surveyor "Alice" has finished setup without the photos or equipment details
    And the lead surveyor has ended the survey
    When the surveyor re-enters the completed survey
    Then the surveyor is told the survey is complete
