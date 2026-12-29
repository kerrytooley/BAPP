Feature: Showing progress after a tap
  As an admin or surveyor
  I want the app to show it is working as soon as I tap a button
  So that I know it hasn't frozen while it creates or joins a survey

  Scenario: Creating a survey shows progress until the admin code screen
    Given the create survey screen is open
    And creating the survey takes a while
    When the admin enters the survey name "Dusk count"
    And the admin continues
    Then the Continue button shows it is busy
    And a loading screen says "Creating survey…"
    When the survey finishes saving
    Then the admin is taken to save their admin code
    And the loading screen goes away

  Scenario: Joining a survey shows progress and ignores repeated taps
    Given the input code screen is open
    And joining the survey takes a while
    When the surveyor enters the code "BAT123" and continues
    And the surveyor taps Continue again
    Then a loading screen says "Joining survey…"
    And the survey is only joined once
    When the survey finishes joining
    Then the surveyor is taken to confirm the code
    And the loading screen goes away

  Scenario: A failed join clears the progress and shows the error
    Given the input code screen is open
    And joining the survey will fail
    When the surveyor enters the code "BAT123" and continues
    Then the error "Couldn't load the survey. Check your connection and try again" is shown
    And the loading screen goes away
    And the Continue button can be tapped again

  Scenario: A quick join doesn't flash the loading screen
    Given the input code screen is open
    When the surveyor enters the code "BAT123" and continues
    Then the surveyor is taken to confirm the code
    And the loading screen is never shown

  Scenario: A joined survey shows placeholders while its details load
    Given the code confirmation screen is open before the survey has loaded
    Then placeholders are shown instead of the survey details
    When the survey details arrive
    Then the survey name "Dusk count - SW1A 1AA" is shown

  Scenario: A new admin code shows a placeholder until it has been generated
    Given the save admin code screen is open before the survey has loaded
    Then a code placeholder is shown instead of the admin code
    And the admin can't continue or share yet
    When the admin code "ADMIN1" arrives
    Then the admin code "ADMIN1" is shown and can be shared

  Scenario: The surveyor code shows a placeholder until it has been generated
    Given the share code screen is open before the survey has loaded
    Then a code placeholder is shown instead of the surveyor code
    When the surveyor code "BAT123" arrives
    Then the surveyor code "BAT123" is shown and can be shared
