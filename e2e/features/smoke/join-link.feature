Feature: Surveyor joins a survey from a link
  As a surveyor paid to turn up and run a survey
  I want to tap the link the admin sent me
  So that BAPP opens and joins the survey without me typing a code

  Background:
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone

  Scenario: Tapping the link with BAPP open joins the survey
    When the surveyor taps the survey link the admin shared
    Then the survey details "Dusk count - SW1A 1AA" are shown for confirmation
    When the surveyor confirms the survey they are joining
    And selects the lead surveyor "Alice"
    Then their surveyor details show "Alice" on the survey "Dusk count"

  Scenario: Tapping the link with BAPP closed opens it and joins the survey
    When the surveyor taps the survey link the admin shared while BAPP is closed
    Then the survey details "Dusk count - SW1A 1AA" are shown for confirmation

  Scenario: Tapping the link with no signal asks the surveyor to check their connection
    Given the phone loses signal
    When the surveyor taps the survey link the admin shared
    Then the surveyor sees the error "Couldn't load the survey. Check your connection and try again"
    When the phone gets signal again
    And the surveyor tries the code again
    Then the survey details "Dusk count - SW1A 1AA" are shown for confirmation

  Scenario: Tapping the link again with no signal reopens a survey already joined
    When the surveyor taps the survey link the admin shared
    And the surveyor confirms the survey they are joining
    And selects the lead surveyor "Alice"
    And the surveyor confirms their details
    And the phone loses signal
    And the surveyor taps the survey link the admin shared
    Then the survey details "Dusk count - SW1A 1AA" are shown for confirmation
