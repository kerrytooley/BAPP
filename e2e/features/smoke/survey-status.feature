Feature: Admin views survey status
  As a survey admin
  I want to reopen my survey with its admin code
  So that I can check the schedule and track each surveyor's setup

  Scenario: Admin reopens a scheduled survey and sees its details
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice", scheduled a year from today starting at "20:00" with sunset at "20:30" and ending at "23:00"
    And the admin has returned to the welcome screen
    And the admin opens the app on a different phone
    When the admin reopens the survey with their admin code
    Then the survey status shows the survey "Dusk count - SW1A 1AA"
    And the survey status shows the scheduled date
    And the survey status shows:
      | Start time          | 20:00 |
      | Sunrise/sunset time | 20:30 |
      | End time            | 23:00 |
    And the survey status shows "Draft" with "0 of 1 surveyors completed"
    And the survey status shows the shared surveyor code
    When the admin expands "Survey setup"
    Then the survey status shows:
      | Survey details        | Complete |
      | Red line boundary     | Missing  |
      | Surveyors & locations | Complete |
    When the admin expands "Lead Surveyor: Alice"
    Then the survey status shows:
      | Location          | Not required |
      | Start weather     | Missing      |
      | Front view photo  | Missing      |
      | Equipment details | Missing      |

  Scenario: Admin sees the lead surveyor's setup progress after they join
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone
    And the lead surveyor "Alice" has joined, entered the start weather and skipped the photos and equipment
    And the admin opens the app on a different phone
    When the admin reopens the survey with their admin code
    And the admin expands "Lead Surveyor: Alice"
    Then the survey status shows:
      | Location          | Not required |
      | Start weather     | Incomplete   |
      | Front view photo  | Missing      |
      | Equipment photo   | Missing      |
      | Equipment details | Missing      |
      | End weather       | Missing      |

  Scenario: An unknown admin code is rejected
    When the admin tries to reopen a survey with the admin code "zzzzzz"
    Then the admin sees "Survey not found"
