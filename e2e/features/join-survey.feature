Feature: Surveyor joins a survey
  As a surveyor
  I want to join my team's survey with the code the admin shared
  So that I can set up my location and start recording

  Background:
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone

  Scenario: Lead surveyor joins with the shared code and completes setup
    When the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    Then the survey details "Dusk count - SW1A 1AA" are shown for confirmation
    When the surveyor confirms the survey they are joining
    And selects the lead surveyor "Alice"
    Then their surveyor details show "Alice" on the survey "Dusk count"
    When the surveyor confirms their details
    And enters the start weather as "18" degrees and "Wet"
    And skips the location photos
    And skips the equipment details
    Then the survey setup is complete
    When the surveyor continues to the survey
    Then they can add a new bat observation

  Scenario: An unknown surveyor code is rejected
    When the surveyor chooses to join as a surveyor
    And enters the surveyor code "zzzzzz"
    Then the surveyor sees the error "Oops! Looks like there's no survey matching that code"
