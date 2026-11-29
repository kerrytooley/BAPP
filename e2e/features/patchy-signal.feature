Feature: Using the app with patchy mobile signal
  As someone running a bat survey in the field
  I want the app to cope when my phone loses signal
  So that I don't lose work, and I know when to try again

  # The phone loses signal when Toxiproxy cuts the app off from the Firebase
  # emulators. Each phone has launched online first, so it is already signed in.

  Scenario: A survey set up with no signal is saved once the signal returns
    Given the app is open on the welcome screen
    And the phone loses signal
    When an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    Then the survey is not yet saved in the Firebase emulator
    When the phone gets signal again
    Then the survey is saved in the Firebase emulator
    When the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone
    And the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    Then the survey details "Dusk count - SW1A 1AA" are shown for confirmation

  Scenario: A surveyor with no signal is asked to check their connection, then joins once it returns
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone
    And the phone loses signal
    When the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    Then the surveyor sees the error "Couldn't load the survey. Check your connection and try again"
    When the phone gets signal again
    And the surveyor tries the code again
    Then the survey details "Dusk count - SW1A 1AA" are shown for confirmation

  Scenario: An admin with no signal is asked to check their connection, then reopens the survey once it returns
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the admin opens the app on a different phone
    And the phone loses signal
    When the admin enters their admin code
    Then the admin sees "Couldn't load the survey"
    When the phone gets signal again
    And the admin dismisses the message and tries again
    Then the survey status shows the survey "Dusk count - SW1A 1AA"

  Scenario: Setup done while the signal drops out reaches the admin once it returns
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone
    When the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    And the surveyor confirms the survey they are joining
    And selects the lead surveyor "Alice"
    And the surveyor confirms their details
    And the phone loses signal
    And enters the start weather as "18" degrees and "Wet"
    And skips the location photos
    And skips the equipment details
    Then the survey setup is complete
    When the phone gets signal again
    Then the start weather is saved in the Firebase emulator
    When the admin opens the app on a different phone
    And the admin reopens the survey with their admin code
    And the admin expands "Lead Surveyor: Alice"
    Then the survey status shows:
      | Start weather | Incomplete |
