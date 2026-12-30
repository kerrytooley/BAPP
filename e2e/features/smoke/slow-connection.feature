Feature: Using the app on a slow connection
  As someone running a bat survey with weak mobile signal
  I want the app to keep working when Firebase is slow to respond
  So that I can still set up and join surveys

  # Toxiproxy adds about 1.5 seconds to every round trip between the app and
  # the Firebase emulators, long enough for the app's loading overlay to show.

  Background:
    Given the connection to Firebase has 1500ms of latency

  Scenario: A survey set up on a slow connection can be joined from another phone
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone
    When the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    Then the app shows "Joining survey…" while it loads
    And the survey details "Dusk count - SW1A 1AA" are shown for confirmation
    When the surveyor confirms the survey they are joining
    And selects the lead surveyor "Alice"
    And the surveyor confirms their details
    And enters the start weather as "18" degrees and "Wet"
    And skips the location photos
    And skips the equipment details
    Then the survey setup is complete

  Scenario: An admin reopens a survey from another phone on a slow connection
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the admin opens the app on a different phone
    When the admin enters their admin code
    Then the app shows "Opening survey…" while it loads
    And the survey status shows the survey "Dusk count - SW1A 1AA"
    And the survey status shows "Draft" with "0 of 1 surveyors completed"
