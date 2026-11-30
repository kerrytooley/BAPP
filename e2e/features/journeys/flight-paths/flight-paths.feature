@flight-paths
Feature: Drawing flight paths
  As a surveyor
  I want to draw a bat's flight path on the red line boundary
  So that the report shows where it flew

  Background:
    Given an admin has set up the survey "Boundary walk" in "SW1A 1AA" with a red line boundary and lead surveyor "Alice" pinned on it
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone
    And the lead surveyor "Alice" has joined and is on the survey screen

  Scenario: Surveyor draws an overhead flight path
    When the surveyor starts a "Common Pipistrelle" observation
    And draws an overhead flight path on the red line boundary
    Then the observation shows overhead flight path "A"
    When saves the observation
    Then the "Common Pipistrelle" observation is saved in Firebase with overhead flight path "A"

  Scenario: A second observation reuses an existing flight path
    Given the surveyor starts a "Common Pipistrelle" observation
    And draws an overhead flight path on the red line boundary
    And saves the observation
    When the surveyor starts a "Noctule" observation
    And reuses overhead flight path "A"
    Then the observation shows overhead flight path "A"
    When saves the observation
    Then the "Common Pipistrelle" and "Noctule" observations share the same flight path in Firebase
