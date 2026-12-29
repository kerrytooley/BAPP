@observations
Feature: Recording bat observations
  As a surveyor
  I want to add, update and remove bat observations from the survey screen
  So that the survey records what I saw and heard

  Background:
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone
    And the lead surveyor "Alice" has joined and is on the survey screen

  Scenario: Surveyor adds a detailed observation
    When the surveyor adds a "Common Pipistrelle" observation with:
      | Seen      | 3                     |
      | Heard     | 2                     |
      | Emergence | Yes                   |
      | Frequency | 45                    |
      | Direction | North east            |
      | Notes     | Emerged from the eaves |
    Then the survey screen shows "Common Pipistrelle" seen 3 and heard 2
    And the "Common Pipistrelle" observation is saved in Firebase with:
      | Seen      | 3                      |
      | Heard     | 2                      |
      | Emergence | Yes                    |
      | Frequency | 45                     |
      | Direction | North east             |
      | Notes     | Emerged from the eaves |

  Scenario: Surveyor quickly adds a sighting and undoes it
    Given the surveyor adds a "Noctule" observation
    When the surveyor taps +seen on the "Noctule" observation
    Then the toast says the seen count was updated to 2
    And the survey screen shows "Noctule" seen 2 and heard 0
    When undoes the count change
    Then the survey screen shows "Noctule" seen 1 and heard 0
    And the "Noctule" observation is saved in Firebase with:
      | Seen | 1 |

  Scenario: Surveyor edits an observation from the survey screen
    Given the surveyor adds a "Serotine" observation
    When the surveyor edits the "Serotine" observation to:
      | Heard     | 4       |
      | Direction | South   |
    Then the survey screen shows "Serotine" seen 1 and heard 4
    And the "Serotine" observation is saved in Firebase with:
      | Heard     | 4     |
      | Direction | South |

  Scenario: Surveyor deletes an observation
    Given the surveyor adds a "Barbastelle" observation
    When the surveyor swipes to delete the "Barbastelle" observation
    Then the "Barbastelle" observation is no longer shown
    And the "Barbastelle" observation is deleted from Firebase

  Scenario: An out-of-range frequency can't be saved
    When the surveyor starts a "Common Pipistrelle" observation
    And enters the frequency "200"
    Then the error "Enter a value between 10 and 150" is shown for the frequency
    And the observation cannot be saved
    When enters the frequency "45"
    Then the observation can be saved

  Scenario: Bat types already recorded here are offered first
    When the surveyor opens the bat type list
    Then no bat types are shown as recently used
    When picks "Noctule" and saves the observation
    And the surveyor adds a "Serotine" observation
    And the surveyor opens the bat type list
    Then the recently used bat types are "Serotine, Noctule"
    When picks the recently used "Noctule"
    Then a new "Noctule" observation is opened
