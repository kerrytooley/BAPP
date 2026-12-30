Feature: Moving surveys to the membership model without interrupting anyone
  As someone already using BAPP
  I want my surveys and codes to keep working through the 1.1 rollout
  So that the change to who can see a survey doesn't get in my way

  Scenario: A survey made with 1.0 opens in 1.1 before the backfill
    Given a survey "Old count" in "SW1A 1AA" with lead surveyor "Alice" was made with version 1.0
    When the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    Then the survey details "Old count - SW1A 1AA" are shown for confirmation
    And this phone has become a member of the survey

  Scenario: A survey made with 1.0 still opens after the backfill
    Given a survey "Old count" in "SW1A 1AA" with lead surveyor "Alice" was made with version 1.0
    And the operator has run the backfill migrations
    When the admin enters their admin code
    Then the survey status shows the survey "Old count - SW1A 1AA"
    And this phone has become an admin of the survey

  @membership-rules
  Scenario: After the switch-over, a survey made with 1.0 opens with its codes
    Given a survey "Old count" in "SW1A 1AA" with lead surveyor "Alice" was made with version 1.0
    And the operator has run the backfill migrations
    And the operator has switched over to the membership rules
    When the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    Then the survey details "Old count - SW1A 1AA" are shown for confirmation
    When the surveyor confirms the survey they are joining
    And selects the lead surveyor "Alice"
    Then their surveyor details show "Alice" on the survey "Old count"

  @membership-rules
  Scenario: After the switch-over, a new survey is set up, joined and reopened
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone
    When the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    Then the survey details "Dusk count - SW1A 1AA" are shown for confirmation
    When the admin opens the app on a different phone
    And the admin reopens the survey with their admin code
    Then the survey status shows the survey "Dusk count - SW1A 1AA"

  Scenario: The admin deletes a survey
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    When the admin reopens the survey with their admin code
    And the admin deletes the survey
    Then the welcome screen is shown
    And the survey is gone from the Firebase emulator

  Scenario: A surveyor's phone is told when the survey is deleted
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone
    When the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    Then the survey details "Dusk count - SW1A 1AA" are shown for confirmation
    When the admin deletes the survey on their own phone
    Then the surveyor is told the survey is no longer available
    When the surveyor removes it from this phone
    Then the welcome screen is shown

  Scenario: A surveyor re-enters their code without signal
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone
    When the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    Then the survey details "Dusk count - SW1A 1AA" are shown for confirmation
    When the surveyor goes back to the welcome screen
    And the phone loses signal
    And the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    Then the survey details "Dusk count - SW1A 1AA" are shown for confirmation
