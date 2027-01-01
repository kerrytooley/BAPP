@opens-maps
Feature: Directions to the survey site
  As a surveyor or survey admin
  I want to open the site in my phone's maps app
  So that I can get there without copying the postcode

  Scenario: Surveyor gets directions to the exact site before joining
    Given the survey "Dusk count" with its site marked at "SW1A 1AA" has been set up
    When the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    Then the survey details "Dusk count - SW1A 1AA" are shown for confirmation
    And directions are offered to the exact site
    When they ask for directions
    Then the phone's maps app opens

  Scenario: Surveyor is told when directions only go to the postcode
    Given the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice" has been set up
    When the surveyor chooses to join as a surveyor
    And enters the shared surveyor code
    Then directions are offered to the postcode only
    When they ask for directions
    Then the phone's maps app opens

  Scenario: Admin gets directions, then carries on with the survey
    Given the survey "Dusk count" with its site marked at "SW1A 1AA" has been set up
    And the admin reopens the survey with their admin code
    When they ask for directions
    Then the phone's maps app opens
    When they go back to BAPP
    Then the survey status shows the survey "Dusk count - SW1A 1AA"
